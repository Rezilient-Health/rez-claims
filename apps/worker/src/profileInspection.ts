import { createHash } from 'node:crypto';
import { Connections, EdiVersion, certificationPreparation, ediKey, wakeMedDraft } from '@rez-claims/contracts';
import { compareRemittanceGrouping, indexClaimArchive, inspectTestSubmissions, tokenize } from '@rez-claims/x12';
import { LocalFolderExchangeAdapter } from '@rez-claims/integrations';
import type { createLocalClaims } from '@rez-claims/db';

type Scope = {
  enabled: true;
  role: 'admin';
  partner: string;
  employer: string;
  revision: number;
  format: '837P' | '837I' | '835';
  alias: string;
  settingsRevision: number;
  digest: string;
};
// Isolated test-host inspection only. The trusted assignment selects one saved
// version and one archived file. No connection resolution or publication.
export async function inspectProfileArchive(
  store: Pick<ReturnType<typeof createLocalClaims>, 'ediSnapshot'>,
  files: LocalFolderExchangeAdapter,
  assignment?: Scope,
) {
  if (
    !assignment ||
    assignment.enabled !== true ||
    assignment.role !== 'admin' ||
    !['837P', '837I', '835'].includes(assignment.format) ||
    !/^[a-f0-9]{64}$/.test(assignment.digest) ||
    !(files instanceof LocalFolderExchangeAdapter)
  )
    throw Error('INSPECTION_DISABLED');
  const { format, alias, digest, partner, employer, revision, settingsRevision } = assignment;
  const outbound = format === '835';
  const load = async () => {
    const key = ediKey({ ...wakeMedDraft(), partner, employer });
    const { drafts, settings, version } = await store.ediSnapshot(key);
    const current = drafts.find((d) => d.version === revision);
    if (
      !current ||
      revision !== drafts.length ||
      current.profile.partner !== partner ||
      current.profile.employer !== employer ||
      current.profile.environment !== 'Test'
    )
      throw Error('PROFILE_CHANGED');
    const profile = EdiVersion.parse(current).profile;
    const connections = Connections.parse(settings.connections);
    const route = connections[outbound ? 'remit' : 'inbound'];
    if (
      !alias ||
      profile.routeAlias !== alias ||
      profile.transport !== route.transport ||
      version !== settingsRevision ||
      settings.partner !== alias ||
      settings.environment !== 'test-preview' ||
      !profile.payerId ||
      !(outbound
        ? profile.remittance
        : format === '837I'
          ? profile.institutional
          : profile.professional)
    )
      throw Error('ROUTE_UNVERIFIED');
    // Include both sides of this exchange and its archive. Neither profile values
    // nor unchanged paths identify a particular approved test revision.
    const snapshot = {
      profile, revision, settingsRevision, format,
      direction: outbound ? 'outbound' : 'inbound',
      environment: settings.environment,
      route,
      response: connections[outbound ? 'response' : 'outbound'],
      archive: connections.archive,
      ...(outbound && { trigger: settings.trigger }),
    };
    return { settings, snapshot };
  };
  const { snapshot: before, settings } = await load();
  const bytes = await files.readVerifiedArchive(digest);
  if (!bytes) throw Error('MISSING_ARCHIVE');
  const p = before.profile;
  const external = {
    qualifier: p.partnerQualifier,
    interchangeId: p.partnerIsa,
    applicationId: p.partnerGs,
  };
  const internal = { qualifier: p.rezQualifier, interchangeId: p.rezIsa, applicationId: p.rezGs };
  const index = indexClaimArchive(
    bytes,
    { size: bytes.length, sha256: digest },
    {
      usage: 'T',
      direction: outbound ? 'outbound' : 'inbound',
      sender: outbound ? internal : external,
      receiver: outbound ? external : internal,
      interchangeVersion: '00501',
      guides: [{ group: outbound ? 'HP' : 'HC', format, version: p.guides[format] }],
    },
  );
  if (!outbound) {
    inspectTestSubmissions(bytes, p.payerId);
  } else {
    const { segments } = tokenize(bytes);
    for (const entry of index.entries) {
      // Only a single payer header can supply the ID. A payee or service
      // reference with the same value cannot stand in for the payer.
      const body = segments.slice(entry.firstSegment, entry.lastSegment - 1);
      const payer = body.findIndex((s) => s[0] === 'N1' && s[1] === 'PR');
      const end = body.findIndex((s) =>
        (s[0] === 'N1' && s[1] !== 'PR') || ['LX', 'CLP', 'SVC', 'PLB'].includes(s[0]!),
      );
      const isId = (s: string[]) => s[0] === 'REF' && s[1] === '2U';
      const id = body.findIndex(isId);
      if (
        payer < 0 || id <= payer || id >= end || body[id]?.[2] !== p.payerId ||
        body.filter(isId).length !== 1 ||
        body.filter((s) => s[0] === 'N1' && s[1] === 'PR').length !== 1
      )
        throw Error('PAYER_UNVERIFIED');
    }
  }
  const grouping = outbound ? compareRemittanceGrouping(bytes, p.batching) : undefined;
  if (grouping?.matches === false) throw Error('GROUPING_MISMATCH');
  const snapshot = JSON.stringify(before);
  if (JSON.stringify((await load()).snapshot) !== snapshot) throw Error('PROFILE_CHANGED');
  return {
    revision,
    settingsRevision,
    digest,
    format,
    transactions: index.entries.length,
    ...(grouping && { grouping }),
    fingerprint: createHash('sha256').update(snapshot).digest('hex'),
    direction: before.direction,
    // A valid file can still have unresolved test-plan checks.
    preparation: certificationPreparation(p, format, settings),
    guide: p.guides[format],
    deliveryAllowed: false as const,
  };
}
