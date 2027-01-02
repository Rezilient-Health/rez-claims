import { AmountCommand, canReadAmounts } from '@rez-claims/contracts';
import { dailyPdf } from './dailyPdf.js';
import type { ReportReceipt } from '@rez-claims/contracts';
import { escalationAnalysis, escalationSnapshot } from './escalationAdvisor.js';
import { approvalAnalysis, approvalFacts, type ApprovalAdvisor } from './approvalAdvisor.js';
import { IntakeRejections, SetupQuestion, PaymentSetupCommand, PayeeReviews, PayeeReviewCommand } from '@rez-claims/contracts';
import { TimelineRequest, PostingAuditRequest, ServiceBoard, ServiceCommand, ScheduleCommand, ScheduleInbox } from '@rez-claims/contracts';
import { workflows } from './workflows.js';
import { verifiedRead } from './verifiedRead.js';
import { refreshReads } from './refreshReads.js';
import { readRecoveryStatus } from './recoveryStatus.js';
import { paymentRehearsal } from './paymentRehearsal.js';
import { createHash } from 'node:crypto';
import { registeredCsv, reportCsv } from './reportCsv.js';
import { sampleReport, runHoldChecks } from '@rez-claims/domain';
import { routeProbe } from '@rez-claims/integrations';
import { localSessions } from './localSessions.js';
import { createServer } from 'node:http';
import {
  MixedQueue, MixedCommand, SiteConfirmation, Certification, CertificationLog, EdiChange, EdiLibrary, EdiVersion, PlanChange, PlanEvent, ClaimPlanHistory, PlanReassessments, PlanLibrary, PlanFinding, PlanPreview, PlanDecisionEvidence, planDecisionCsv,
  ScheduleBatch,
  PaymentAuditQuery,
  localPaymentAuditCsv, reviewAuditCsv,
  mayExportPaymentAudit,
  ScheduleLines,
  ScheduleCoverage,
  type ServicePeriod,
  DailyQuery, TransactionQuery, transactionReport,
  paymentRegister,
  registerCSV,
  registerOnHold,
  dailyReport,
  RegisteredDownload,
  RegisteredQuery,
  RegisteredComparison,
  RegisteredReport,
  reportAgreement,
  ReportRequest,
  mayPreviewReport,
  createFrameworkStatus,
  IntakeResponse,
  Operator,
  VerifiedEmployee,
  type EmployeeAudit,
  AuditFilter,
  AuditPage,
  RouteCheck,
  RouteCheckResult,
  routeDraftDigest,
  OpsCommand,
  EmployerDirectory,
  ClaimsPatients,
  RegistryClaimId,
  RegistryQuery,
  PriorSearch, PriorResults,
  type RegistryPage,
  checkedRegistryPage,
  Overview,
  allowed,
  commandWorkspace,
  ReceiptId,
  ReceivedFile,
  LocalCommand,
  AlertSettings,
  Alerts,
  Reference,
  ReferenceDraft,
  LocalRuns,
  WorkFilter,
  WorkPage,
  ReviewCommand,
} from '@rez-claims/contracts';
import type { createPreview } from './preview.js';

// Keep the existing conflict codes for clients. Only disclose known, actionable
// failure categories, never record contents or underlying database errors.
function conflict(error: unknown, code: string) {
  if (error instanceof Error) {
    switch (error.message) {
      case 'EMPLOYEE_EVIDENCE_REQUIRED':
        return { error: code, reason: 'employee_evidence' };
      case 'INDEPENDENT_FINANCE_REQUIRED':
        return { error: code, reason: 'independent_finance' };
      case 'EMPLOYER_EVIDENCE_MISMATCH':
        return { error: code, reason: 'employer_history' };
      case 'BANK_AUTHORIZATION_MISSING':
        return { error: code, reason: 'bank_authorization_missing' };
      case 'BANK_REJECTED':
        return { error: code, reason: 'bank_rejected' };
      case 'AWAITING_FUNDS':
        return { error: code, reason: 'bank_funding' };
      case 'CHECK_TEST_RECIPIENT':
        return { error: code, reason: 'recipient_readiness' };
      case 'TRANSFER_NOT_LOCATED':
        return { error: code, reason: 'transfer_not_located' };
      case 'BANK_MISMATCH':
      case 'BANK_OUTCOME_UNKNOWN':
        return { error: code, reason: 'bank_verification' };
      case 'REJECTION_REVIEW_CONFLICT':
        return { error: code, reason: 'rejection_review' };
      case 'RETURN_REVIEW_CONFLICT':
        return { error: code, reason: 'return_review' };
      case 'LEDGER_CONFLICT':
        return { error: code, reason: 'ledger_conflict' };
      case 'BANK_EVIDENCE_MISMATCH':
        return { error: code, reason: 'bank_history' };
      case 'REFERENCE_CONFLICT':
        return { error: code, reason: 'bank_reference' };
      case 'SCHEDULE_CHANGED':
        return { error: code, reason: 'schedule' };
      case 'ROSTER_CHANGED':
        return { error: code, reason: 'roster' };
      case 'REFERENCE_CHANGED':
        return { error: code, reason: 'reference' };
      case 'RESPONSE_EVIDENCE_MISMATCH':
      case 'INVALID_REMITTANCE':
      case 'INVALID_REMITTANCE_LINE':
        return { error: code, reason: 'remittance' };
      case 'INVALID_ACKNOWLEDGMENT':
        return { error: code, reason: 'acknowledgment' };
      case 'SUBMISSION_MISMATCH':
        return { error: code, reason: 'submission' };
      case 'INVALID_HISTORY':
        return { error: code, reason: 'review_history' };
      case 'REPRICE_REQUIRED':
        return { error: code, reason: 'reprice' };
    }
  }
  return { error: code };
}

export function createApiServer(
  preview?: ReturnType<typeof createPreview>,
  intake?: {
    exerciseStatus?(): Promise<{ state: string; attempt: number }>;
    requestExercise?(restage?: number): Promise<void>;
    mixedQueue?(role: Operator): Promise<MixedQueue>;
    requestMixed?(input: MixedCommand, role: Operator, employee?: EmployeeAudit,
      authorized?: () => Promise<boolean>): Promise<void>;
    confirmSite?(input: SiteConfirmation, role: Operator, employee?: EmployeeAudit,
      authorized?: () => Promise<boolean>): Promise<void>;
    detail?(id: string, withCoverage?: boolean, siteRole?: Operator): Promise<ReceivedFile | null>;
    list(): Promise<IntakeResponse['receipts']>;
  },
  local?: {
    planDecision?(id:string,role:Operator,employee?:EmployeeAudit):Promise<PlanDecisionEvidence>;
    planImpact?(target:string,role:Operator,employee?:EmployeeAudit):Promise<PlanPreview>;
    planHistory?(claim:string,role:Operator):Promise<ClaimPlanHistory>;
    planReassessments?(role:Operator):Promise<PlanReassessments>;
    planLibrary?():Promise<PlanLibrary>;
    planFinding?(id:string,role:Operator):Promise<PlanFinding>;
    planChange?(change: PlanChange, role: Operator, employee?: EmployeeAudit,
      authorized?: () => Promise<boolean>): Promise<PlanEvent>;
    certificationLog?(): Promise<CertificationLog>;
    saveCertification?(input: Certification, role: 'admin' | 'sandbox', employee?: EmployeeAudit): Promise<CertificationLog>;
    ediVersions?(): Promise<EdiVersion[]>;
    saveEdi?(input: EdiChange, role: 'admin' | 'sandbox', employee?: EmployeeAudit): Promise<EdiVersion>;
    reviewTimeline?(input:TimelineRequest,role:Operator,employee?:EmployeeAudit): Promise<string>;
    amountAlerts?: ReturnType<typeof import('@rez-claims/db').createLocalClaims>['amountAlerts'];
    recordExport?(receipt: ReportReceipt, role: Operator, employee?: EmployeeAudit): Promise<void>;
    audit?(input: AuditFilter): Promise<AuditPage>;
    scheduleLines?(batch: string): Promise<ScheduleLines | null>;
    scheduleCoverage?(batch: string): Promise<ScheduleCoverage | null>;
    registeredComparison?(
      batch: string,
      baseline: string,
      period?: ServicePeriod,
    ): Promise<RegisteredComparison | null>;
    registeredReport?(batch: string, period?: ServicePeriod): Promise<RegisteredReport | null>;
    priorClaims?(input: PriorSearch): Promise<PriorResults>;
    registryPage?(input: RegistryQuery): Promise<RegistryPage>;
    patients?(claimId?: string): Promise<ClaimsPatients>;
    employers?(): Promise<EmployerDirectory>;
    settingsRevision?(): Promise<number>;
    overview?(withCoverage?: boolean, financeGroups?: boolean, includeTransactions?: boolean): Promise<Overview>;
    operate?(input: OpsCommand, employee?: EmployeeAudit, authorized?: () => Promise<boolean>): Promise<void>;
    alerts?(input: AlertSettings): Promise<Alerts>;
    alertPages?(input: AlertSettings, teams: AlertSettings['team'][]): Promise<Map<string, Alerts>>;
    references?(): Promise<Reference[]>;
    importReference?(input: unknown, employee?: EmployeeAudit, authorized?: () => Promise<boolean>): Promise<void>;
    worklist(filter: WorkFilter): Promise<WorkPage>;
    approvalAdvisor?: ApprovalAdvisor;
    paymentDiagnostic?: import('@rez-claims/db').StoredPaymentRoutes['diagnose'];
    paymentSetup?: import('@rez-claims/db').StoredPaymentRoutes['access'];
    list(before?: string, batchId?: string, withCoverage?: boolean, reviewExport?: string): Promise<LocalRuns>;
    command(command: LocalCommand, role: Operator, employee?: EmployeeAudit,
      authorized?: () => Promise<boolean>): Promise<void>;
  },
  access:
    | Operator
    | (((authorization: string | undefined) => Promise<VerifiedEmployee | null>) & {
      signOut?: (employee: VerifiedEmployee) => Promise<void>;
    }) = 'sandbox',
  rehearsal = paymentRehearsal(),
  recoveryFolder?: string,
  comparisonReviewers: ReadonlySet<string> = new Set(),
  scheduleAccess?:(employee:VerifiedEmployee)=>{
    intakeRejections?(viewer:VerifiedEmployee,authorized:()=>Promise<boolean>):Promise<IntakeRejections>;
    payees?(viewer:VerifiedEmployee,authorized:()=>Promise<boolean>,input?:PayeeReviewCommand):Promise<PayeeReviews>;
    correctionExport?(actor:EmployeeAudit,requestId:string):Promise<string>;
    inbox(actor:EmployeeAudit, selected?:string, authorized?:()=>Promise<boolean>):Promise<ScheduleInbox>;
    command(actor:EmployeeAudit,command:ScheduleCommand,authorized:()=>Promise<boolean>):Promise<void>;
  }|undefined,
  serviceAccess?: (employee: VerifiedEmployee) => (
    ((command?: ServiceCommand, sessionActive?: () => Promise<boolean>) => Promise<ServiceBoard>) & {
      acceptsViewer: (viewer: VerifiedEmployee) => boolean;
      prepareAudit?: (input: PostingAuditRequest, viewer: VerifiedEmployee, sessionActive?: () => Promise<boolean>) =>
        Promise<{ request: string; csv: string }>;
    }
  ) | undefined,
  direct?: ReturnType<typeof import('./connect.js').merchantLab>,
  gateway?: ReturnType<typeof import('./employeeGateway.js').employeeGateway>,
) {
  if (gateway && (access !== gateway.access || direct)) throw Error('INVALID_GATEWAY');
  function assignedMonitor(viewer: VerifiedEmployee) {
    if (viewer.role === 'observer') return;
    const monitor = serviceAccess?.(viewer);
    return monitor?.acceptsViewer?.(viewer) ? monitor : undefined;
  }
  const routeRejection = local?.approvalAdvisor && escalationAnalysis(local.approvalAdvisor);
  const compareAudit = local?.approvalAdvisor && approvalAnalysis(local.approvalAdvisor);
  const overviews = refreshReads<Overview>();
  const registers = refreshReads<LocalRuns>();
  const runs = refreshReads<LocalRuns>();
  const worklists = refreshReads<WorkPage>();
  const alerts = refreshReads<Alerts>();
  const pages = refreshReads<Map<string, Alerts>>();
  const filters = new Map<string, Set<AlertSettings['team']>>();
  async function readAlerts(scope: string, settings: AlertSettings) {
    if (!local?.alertPages)
      return alerts(scope + JSON.stringify(settings), async () =>
        Alerts.parse(await local!.alerts!(settings)),
      );
    // Group only simultaneous team selections within the same authorized scope,
    // batch, thresholds and page. Never reuse an in-flight or completed snapshot.
    const { team, ...common } = settings;
    const key = JSON.stringify([scope, common]);
    const teams = filters.get(key) ?? new Set<AlertSettings['team']>();
    teams.add(team);
    filters.set(key, teams);
    const result = await pages(key, () => {
      filters.delete(key);
      return local.alertPages!(common, [...teams]);
    });
    return Alerts.parse(result.get(team ?? ''));
  }
  let testing = false;
  const lab = access === 'sandbox' ? localSessions() : null;
  const api = createServer(async (request, response) => {
    response.setHeader('Content-Type', 'application/json');
    response.setHeader('Cache-Control', 'no-store');
    response.setHeader('X-Content-Type-Options', 'nosniff');
    const send = (status: number, data: unknown) => {
      response.writeHead(status);
      response.end(JSON.stringify(data));
    };
    try {
      if (request.method === 'GET' && request.url === '/healthz')
        return send(200, { status: 'ok' });
      if ((request.url === '/webhook' || request.url === '/webhook/thin') && direct && lab) {
        const status = await direct.webhook(request);
        return send(status, { received: status === 200 });
      }
      const credential = gateway ? await gateway.route(request,response) : request.headers.authorization;
      if (credential === null) return;
      let role: Operator;
      let simulationKey: string | undefined;
      let employee: VerifiedEmployee | undefined;
      let authenticated: VerifiedEmployee | null = null;
      if (lab) {
        const session = lab(request, response);
        if (session && 'changed' in session) return send(200, { ok: true });
        simulationKey = session?.workspaceKey;
        if (request.url === '/api/session') {
          if (request.method !== 'GET') return send(403, { error: 'permission_denied' });
          return send(200, {
            mode: 'simulation',
            ...(direct && session?.role === 'finance' ? { directTest: true } : {}),
            workspaceKey: simulationKey,
            role: session?.role ?? null,
            expiresAt: session?.expiresAt ?? null,
          });
        }
        if (!session && request.url !== '/api/preview' && request.url !== '/api/status')
          return send(401, { error: 'signed_out' });
        role = session?.role ?? 'observer';
      } else if (typeof access === 'function') {
        authenticated = await access(credential).catch(() => null);
        const resolved = VerifiedEmployee.safeParse(authenticated);
        if (!resolved.success || resolved.data.expiresAt <= Date.now()) {
          if (gateway) return send(401,{error:'employee_sign_in'});
          response.setHeader('WWW-Authenticate', 'Bearer');
          return send(401, { error: 'unauthorized' });
        }
        employee = resolved.data;
        role = employee.role;
      } else role = access;
      // Bind browser evidence and decisions to the same employee workspace.
      // Direct API clients still authenticate independently without a UI workspace.
      const displayed = request.headers['x-claims-workspace'];
      if (
        displayed !== undefined &&
        displayed !== commandWorkspace(role, employee?.workspaceKey ?? simulationKey)
      ) return send(401, { error: 'workspace_changed' });
      // Authenticate every request before grouping reads. Keep role, managed
      // workspace and synthetic session boundaries separate without retaining tokens.
      const scope = () => JSON.stringify([
        role, employee?.employeeId, employee?.workspaceKey,
        lab && request.headers.cookie
          ? createHash('sha256').update(request.headers.cookie).digest('hex')
          : null,
      ]);
      const attribution = employee
        ? { employeeId: employee.employeeId, role: employee.role }
        : undefined;
      if (request.url === '/api/direct-test' || request.url === '/api/direct-test/guide') {
        if (!direct || !lab) return send(404, { error: 'unavailable' });
        if (role !== 'finance' || !simulationKey || !displayed) return send(403, { error: 'permission_denied' });
        try {
          if (request.url === '/api/direct-test/guide')
            return request.method === 'GET' ? send(200, await direct.guide()) : send(405, {error:'read_only'});
          if (request.method === 'GET') return send(200, await direct.view());
          if (request.method !== 'POST' || request.headers['x-synthetic-run'] !== '1')
            return send(403, { error: 'permission_denied' });
          return send(200, await direct.action(request.headers['x-merchant-action'], 'finance:' + simulationKey));
        } catch { return send(409, { error: 'check_sandbox' }); }
      }
      if (request.url === '/api/recovery-status') {
        if (!lab) return send(404, { error: 'unavailable' });
        if (request.method !== 'GET') return send(405, { error: 'read_only' });
        try {
          return send(200, await readRecoveryStatus(recoveryFolder));
        } catch {
          return send(503, { error: 'unavailable' });
        }
      }
      if (request.url === '/api/payment-rehearsal' && lab) {
        if (role !== 'finance' && role !== 'sandbox')
          return send(403, { error: 'permission_denied' });
        let action = 'status';
        if (request.method === 'POST' && request.headers['x-synthetic-run'] === '1') {
          const next = request.headers['x-rehearsal-action'];
          if (typeof next !== 'string' || !['check', 'confirm', 'reset', 'cancel', 'check-payout', 'confirm-payout', 'cancel-payout'].includes(next))
            return send(400, { error: 'invalid_action' });
          action = next;
        } else if (request.method !== 'GET') return send(403, { error: 'permission_denied' });
        const proof = request.headers['x-rehearsal-confirmation'];
        const result = await rehearsal.run(
          role,
          action,
          typeof proof === 'string' ? proof : undefined,
        );
        return result ? send(200, result) : send(409, { error: 'rehearsal_unavailable' });
      }
      const signOut = typeof access === 'function' ? access.signOut : undefined;
      if (request.method === 'POST' && request.url === '/api/session/logout') {
        if (!authenticated || !signOut || !displayed)
          return send(403, { error: 'permission_denied' });
        await signOut(authenticated);
        gateway?.clear(response);
        return send(200, { ok: true });
      }
      if (request.method === 'GET' && request.url === '/api/session')
        return send(200, {
          mode: 'managed',
          ...(gateway && authenticated ? {employeeTeam:gateway.team(authenticated)} : {}),
          ...(signOut ? { canSignOut: true } : {}),
          role,
          expiresAt: employee?.expiresAt ?? null,
          workspaceKey: employee?.workspaceKey,
          ...(employee && local?.paymentSetup && (role === 'admin' || role === 'finance')
            ? { paymentIntegrations: true } : {}),
          ...(employee && assignedMonitor(employee)?{serviceMonitor:true}:{}),
          ...(employee && scheduleAccess?.(employee) && role!=='observer'?{scheduleReview:true}:{}),
        });
      if (local && request.method === 'GET' && request.url === '/api/hold-checks') {
        response.setHeader('Cache-Control', 'no-store');
        return send(200, await runHoldChecks());
      }
      const currentAccess = async () => {
        if (response.destroyed) return false;
        if (lab) {
          const session = lab(request, response);
          return !!session && 'role' in session && session.role === role;
        }
        if (typeof access !== 'function') return true;
        const next = VerifiedEmployee.safeParse(
          await access(credential).catch(() => null),
        );
        return (
          !response.destroyed &&
          !!employee &&
          employee.expiresAt > Date.now() &&
          next.success &&
          next.data.expiresAt > Date.now() &&
          next.data.role === role &&
          next.data.employeeId === employee.employeeId &&
          next.data.workspaceKey === employee.workspaceKey
        );
      };
      // An upload can outlive its original authorization. Check once after parsing,
      // before dispatch. Never retry a write or report it as canceled after dispatch.
      const maySubmit = async () => {
        if (await currentAccess()) return true;
        if (!response.destroyed) send(401, { error: 'unauthorized' });
        return false;
      };
      const saveEvidence = async (
        write: () => Promise<void>,
        conflict: string,
        success: { recorded: true } | { ok: true } = { recorded: true },
      ) => {
        if (!(await maySubmit())) return;
        try {
          await write();
        } catch (error) {
          if (response.destroyed) return;
          if (error instanceof Error && error.message === 'SERVICE_DENIED')
            return send(401, { error: 'unauthorized' });
          if (await maySubmit()) return send(409, { error: conflict });
          return;
        }
        if (await maySubmit()) return send(200, success);
      };
      // Revalidate before revealing even a missing batch or an evidence conflict.
      // Keep the endpoint's existing error mapping and never repeat the read.
      const readForSession = async <T>(read: T) => {
        const result = await Promise.resolve(read).then(
          (data) => ({ data }),
          (error: unknown) => ({ error }),
        );
        if (!(await currentAccess())) {
          if (!response.destroyed) send(401, { error: 'unauthorized' });
          return;
        }
        if ('error' in result) throw result.error;
        return result;
      };
      const withCoverage = ['sandbox', 'admin', 'reviewer', 'benefits'].includes(role);
      if (request.method === 'GET' && request.url === '/api/operator') return send(200, { role });
      const path = request.url?.split('?', 1)[0];
      if (path === '/api/amount-alerts') {
        response.setHeader('Cache-Control','no-store');
        if (!local?.amountAlerts || !local.overview) return send(404,{error:'unavailable'});
        if (!canReadAmounts(role)) return send(403,{error:'permission_denied'});
        if (request.method==='GET') {
          // Read only. Without a snapshot the inbox cannot enqueue notices.
          try {
            const board = await readForSession(local.amountAlerts({action:'refresh'},role,attribution,currentAccess));
            if (board) return send(200,board.data);
          } catch { return send(409,{error:'alert_review_required'}); }
          return;
        }
        if (request.method!=='POST') return send(405,{error:'invalid_method'});
        if (!displayed || request.headers['content-type']!=='application/json' ||
            request.headers['x-synthetic-run']!=='1') return send(403,{error:'permission_denied'});
        let body = '';
        request.setEncoding('utf8');
        for await (const chunk of request) {
          body += chunk;
          if (body.length>1024) return send(413,{error:'too_large'});
        }
        let command:AmountCommand;
        try { command = AmountCommand.parse(JSON.parse(body)); }
        catch { return send(400,{error:'invalid_request'}); }
        if (command.action==='configure' && role==='admin') return send(403,{error:'permission_denied'});
        if (!await maySubmit()) return;
        try {
          const alerts = local.amountAlerts;
          const current = await readForSession(alerts(command,role,attribution,currentAccess));
          if (!current) return;
          if (command.action==='configure' || !current.data.rules.some(r=>r.enabled)) return send(200,current.data);
          const snapshot = await readForSession(local.overview(true));
          if (!snapshot) return;
          const refreshed = await readForSession(alerts(command,role,attribution,currentAccess,snapshot.data));
          if (refreshed) return send(200,refreshed.data);
        } catch { return send(409,{error:'alert_review_required'}); }
        return;
      }
      const diagnostic = path === '/api/payment-integrations/diagnostic';
      if (path === '/api/payment-integrations' || diagnostic) {
        response.setHeader('Cache-Control', 'no-store');
        if (!local?.paymentSetup) return send(404, { error: 'unavailable' });
        if (!employee || !displayed || (role !== 'admin' && role !== 'finance'))
          return send(403, { error: 'permission_denied' });
        if (diagnostic && (!local.paymentDiagnostic || role !== 'admin' || request.method !== 'POST'))
          return send(403, { error: 'permission_denied' });
        let question: SetupQuestion | undefined;
        let command: PaymentSetupCommand | undefined;
        if (request.method === 'POST') {
          if (request.headers['content-type'] !== 'application/json' ||
              request.headers['x-synthetic-run'] !== '1')
            return send(403, { error: 'permission_denied' });
          let body = '';
          request.setEncoding('utf8');
          for await (const chunk of request) {
            body += chunk;
            if (body.length > 1024) return send(413, { error: 'too_large' });
          }
          try {
            if (diagnostic) question = SetupQuestion.parse(JSON.parse(body));
            else command = PaymentSetupCommand.parse(JSON.parse(body));
          }
          catch { return send(400, { error: 'invalid_request' }); }
          if (!(await maySubmit())) return;
        } else if (request.method !== 'GET') return send(405, { error: 'invalid_method' });
        try {
          if (diagnostic) {
            if (!question || !local.paymentDiagnostic) return send(403, { error: 'permission_denied' });
            const result = await readForSession(local.paymentDiagnostic(employee, currentAccess, question));
            if (result) return send(200, result.data);
            return;
          }
          if (local.paymentDiagnostic && role === 'admin')
            response.setHeader('x-setup-diagnostic', 'available');
          const board = await readForSession(local.paymentSetup(employee, currentAccess, command));
          if (board) return send(200, board.data);
          return;
        } catch (error) {
          if (error instanceof Error && error.message === 'ROLE_DENIED')
            return send(403, { error: 'permission_denied' });
          if (error instanceof Error && error.message === 'CHECK_TEST_RECIPIENT')
            return send(409, conflict(error, 'payment_setup_changed'));
          return send(409, { error: 'payment_setup_changed' });
        }
      }
      if (path === '/api/intake-rejections') {
        response.setHeader('Cache-Control', 'no-store');
        const workspace = employee && scheduleAccess?.(employee);
        if (!employee || !workspace?.intakeRejections || role !== 'admin' || !displayed)
          return send(403, { error: 'permission_denied' });
        if (request.method !== 'GET') return send(405, { error: 'invalid_method' });
        try {
          const result = await readForSession(workspace.intakeRejections(employee, currentAccess));
          if (result) return send(200, IntakeRejections.parse(result.data));
          return;
        } catch { return send(409, { error: 'evidence_changed' }); }
      }
      if (path === '/api/schedule-payees') {
        response.setHeader('Cache-Control', 'no-store');
        const workspace = employee && scheduleAccess?.(employee);
        if (!employee || !workspace || role !== 'finance' || !displayed)
          return send(403, { error: 'permission_denied' });
        let command: PayeeReviewCommand | undefined;
        if (request.method === 'POST') {
          if (!workspace.payees || request.headers['content-type'] !== 'application/json' ||
              request.headers['x-synthetic-run'] !== '1')
            return send(403, { error: 'permission_denied' });
          let body = '';
          for await (const chunk of request) {
            body += chunk;
            if (body.length > 1024) return send(413, { error: 'too_large' });
          }
          try { command = PayeeReviewCommand.parse(JSON.parse(body)); }
          catch { return send(400, { error: 'invalid_request' }); }
          if (!(await maySubmit())) return;
        } else if (request.method !== 'GET') return send(405, { error: 'invalid_method' });
        try {
          const result = await readForSession(workspace.payees?.(employee, currentAccess, command) ?? Promise.resolve([]));
          if (result) return send(200, PayeeReviews.parse(result.data));
          return;
        } catch { return send(409, { error: 'evidence_changed' }); }
      }
      if(path==='/api/schedule-inbox'){
        response.setHeader('Cache-Control','no-store');
        const workspace=employee && scheduleAccess?.(employee);
        if(!workspace || !attribution || !['admin','pricing','benefits','reviewer','finance'].includes(role))
          return send(403,{error:'permission_denied'});
        if(request.method==='GET'){
          try{
            const selected = request.headers['x-schedule-task'];
            if (selected !== undefined) {
              if (!displayed || role !== 'pricing') return send(403,{error:'permission_denied'});
              if (typeof selected !== 'string' || !/^[a-f0-9]{64}$/.test(selected))
                return send(400,{error:'invalid_request'});
            }
            const result=await readForSession(workspace.inbox(attribution,selected,currentAccess));
            if(result)return send(200,ScheduleInbox.parse(result.data));
            return;
          }catch{return send(409,{error:'unverified_evidence'});}
        }
        if(request.method!=='POST')return send(405,{error:'invalid_method'});
        if(!displayed||request.headers['content-type']!=='application/json'||request.headers['x-synthetic-run']!=='1')
          return send(403,{error:'permission_denied'});
        let body='';
        for await(const chunk of request){
          body+=chunk;
          if(body.length>1024)return send(413,{error:'too_large'});
        }
        let command:ScheduleCommand;
        try{command=ScheduleCommand.parse(JSON.parse(body));}
        catch{return send(400,{error:'invalid_request'});}
        if(['SUBMIT_TEST_REQUEST','SAVE_CONTACT_DRAFT','RECORD_SECURE_REQUEST'].includes(command.action) && !['reviewer','pricing','benefits','finance','admin'].includes(role))
          return send(403,{error:'permission_denied'});
        if((command.action==='CODING_REPLY'||command.action==='CLOSE_REQUEST')&&role!=='pricing')
          return send(403,{error:'permission_denied'});
        if((command.action==='ACTIVATE'||command.action==='REVIEW_RECEIPT'||command.action==='CONFIGURE_MAILBOX')&&role!=='admin')return send(403,{error:'permission_denied'});
        return saveEvidence(
          () => workspace.command(attribution, command, currentAccess), 'evidence_changed',
        );
      }
      if (
        local &&
        request.method === 'GET' &&
        (path === '/api/schedule-coverage' || path === '/api/schedule-lines')
      ) {
        response.setHeader('Cache-Control', 'no-store');
        if (!allowed(role, 'reference')) return send(403, { error: 'permission_denied' });
        const params = new URLSearchParams(request.url?.slice(path.length));
        const parsed = ScheduleBatch.safeParse(Object.fromEntries(params));
        if (params.size !== 1 || !parsed.success) return send(400, { error: 'invalid_batch' });
        try {
          const lines = path === '/api/schedule-lines';
          const result = await readForSession(
            lines ? local.scheduleLines?.(parsed.data.batch) : local.scheduleCoverage?.(parsed.data.batch),
          );
          if (!result) return;
          const report = result.data;
          if (!report) return send(404, { error: 'batch_unavailable' });
          if (report.batch !== parsed.data.batch) throw Error('BATCH_MISMATCH');
          return send(200, lines ? ScheduleLines.parse(report) : ScheduleCoverage.parse(report));
        } catch {
          return send(409, { error: 'coverage_unavailable' });
        }
      }
      const prepareExport = async (report:string, contents:string | Uint8Array, scope:string,
        recipient='Internal', purpose='Operational review') => {
        if (local?.recordExport) {
          try {
            const saved = await readForSession(local.recordExport({
              report, scope, recipient, purpose, bytes:Buffer.byteLength(contents),
              digest:createHash('sha256').update(contents).digest('hex'),
            },role,attribution));
            if (!saved) return false;
          } catch {
            send(503,{error:'export_audit_unavailable'});
            return false;
          }
        }
        return true;
      };
      const csv = async (name:string, contents:string, scope=name, recipient?:string, purpose?:string) => {
        if (!await prepareExport(name+'.csv',contents,scope,recipient,purpose)) return;
        response.setHeader('Content-Type', 'text/csv; charset=utf-8');
        response.setHeader('Content-Disposition', 'attachment; filename="' + name + '.csv"');
        response.end(contents);
      };
      if(path==='/api/correction-audit.csv'){
        const workspace=employee && scheduleAccess?.(employee);
        if(!workspace?.correctionExport||!attribution||role!=='finance')return send(403,{error:'permission_denied'});
        if(request.method!=='GET')return send(405,{error:'read_only'});
        const params=new URLSearchParams(request.url?.slice(path.length));
        const requestId=params.get('request');
        if(params.size!==1||!requestId||!/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/.test(requestId))return send(400,{error:'invalid_scope'});
        if(!(await currentAccess()))return send(401,{error:'unauthorized'});
        try{
          const result=await readForSession(workspace.correctionExport(attribution,requestId));
          if(result)return csv('correction-audit-'+requestId,result.data);
          return;
        }catch{return send(409,{error:'unverified_history'});}
      }
      if (local && request.method === 'GET' && path === '/api/review-audit.csv') {
        if (!['admin', 'observer', 'sandbox'].includes(role))
          return send(403, { error: 'permission_denied' });
        const params = new URLSearchParams(request.url?.slice(path.length));
        const runScope = params.get('scope') === 'run';
        const parsed = runScope ? ScheduleBatch.safeParse({ batch: params.get('batch') })
          : PaymentAuditQuery.safeParse(Object.fromEntries(params));
        if (!parsed.success || params.size !== 2) return send(400, { error: 'invalid_scope' });
        const { batch } = parsed.data;
        const claim = runScope ? 'run' : params.get('claim')!;
        try {
          const result = await readForSession(local.list(undefined, batch, false, claim));
          if (!result) return;
          const runs = LocalRuns.parse(result.data);
          if (runs.length !== 1 || runs[0]?.id !== batch)
            return send(404, { error: 'batch_unavailable' });
          const report = reviewAuditCsv(runs[0], claim);
          if (!report) return send(404, { error: 'no_review_returns' });
          return csv('synthetic-review-audit-' + (runScope ? batch : claim), report);
        } catch { return send(412, { error: 'unverified_history' }); }
      }
      if (
        local &&
        request.method === 'GET' &&
        (path === '/api/payment-audit.csv' || path === '/api/payment-register.csv')
      ) {
        const audit = path === '/api/payment-audit.csv';
        if (audit && !mayExportPaymentAudit(role)) return send(403, { error: 'permission_denied' });
        const params = new URLSearchParams(request.url?.slice(path.length));
        const parsed = (audit ? PaymentAuditQuery : ScheduleBatch).safeParse(
          Object.fromEntries(params),
        );
        if (params.size !== (audit ? 2 : 1) || !parsed.success)
          return send(400, { error: audit ? 'invalid_scope' : 'invalid_batch' });
        const { batch } = parsed.data;
        // Both projections use the payment history without enrollment enrichment.
        // Share the evidence read only. Recheck access and render each export independently.
        const result = await verifiedRead(
          'payment_export',
          () => registers(JSON.stringify([scope(), batch]), async () =>
            LocalRuns.parse(await local.list(undefined, batch, false)),
          ),
          currentAccess,
        );
        if (response.destroyed) return;
        if (result.state === 'expired') return send(401, { error: 'unauthorized' });
        if (result.state === 'unavailable') return send(503, { error: 'payment_read_unavailable' });
        const conflictCode = audit ? 'unverified_payment' : 'unverified_totals';
        if (result.state === 'invalid') return send(409, { error: conflictCode });
        const runs = result.data;
        const run = runs[0];
        if (!run || runs.length !== 1 || run.id !== batch)
          return send(404, { error: audit ? 'claim_unavailable' : 'batch_unavailable' });
        try {
          if (audit) {
            const claim = params.get('claim')!;
            if (!run.claims.some((c) => c.id === claim))
              return send(404, { error: 'claim_unavailable' });
            const contents = localPaymentAuditCsv(run, claim);
            if (!contents) return send(409, { error: conflictCode });
            return csv('synthetic-payment-audit-' + claim, contents);
          }
          if (!run.ready) return send(404, { error: 'batch_unavailable' });
          if (registerOnHold(run)) return send(409, { error: conflictCode });
          const report = paymentRegister(run);
          if (!report.rows.length) return send(404, { error: 'empty_register' });
          return csv('synthetic-payments-' + batch, registerCSV(report));
        } catch {
          return send(409, { error: conflictCode });
        }
      }
      if (local?.overview && local.operate && request.method === 'GET' && path === '/api/transactions.csv') {
        if (!['admin','finance','sandbox'].includes(role)) return send(403, { error: 'permission_denied' });
        const params = new URLSearchParams(request.url?.slice(path.length));
        const input = TransactionQuery.safeParse(Object.fromEntries(params));
        if (!input.success || params.size !== new Set(params.keys()).size)
          return send(400, { error: 'invalid_report' });
        try {
          const result = await readForSession(local.overview(false,false,true));
          if (!result) return;
          const {transactions} = Overview.parse({...result.data,role});
          if (!transactions) return send(409,{error:'unavailable'});
          const report = transactionReport(transactions,input.data);
          if (report.net === null) return send(409,{error:'unverified_totals'});
          if (!report.csv) return send(404,{error:'empty_report'});
          return csv('claim-transactions', report.csv, JSON.stringify(input.data));
        } catch {
          return send(409,{error:'unverified_totals'});
        }
      }
      // Same internal session boundary as the Operations overview. The CSV
      // contains only the selected daily aggregates, never individual rows.
      if (
        local?.overview &&
        local.operate &&
        request.method === 'GET' &&
        (path === '/api/daily-report.csv' || path === '/api/daily-report.pdf')
      ) {
        const params = new URLSearchParams(request.url?.slice(path.length));
        const input = DailyQuery.safeParse(Object.fromEntries(params));
        if (!input.success || params.size !== new Set(params.keys()).size)
          return send(400, { error: 'invalid_report' });
        try {
          if (!withCoverage && role !== 'finance' && (input.data.provider || input.data.employer ||
            input.data.service || input.data.basis === 'service')) return send(403, { error: 'permission_denied' });
          const result = await readForSession(local.overview(withCoverage, role === 'finance'));
          if (!result) return;
          const current = Overview.parse({ ...result.data, role });
          const report = dailyReport(current, input.data);
          if (report.conflicts) return send(409, { error: 'unverified_totals' });
          if (!report.csv) return send(404, { error: 'empty_report' });
          const filters = JSON.stringify(input.data);
          if (path.endsWith('.pdf')) {
            const version = createHash('sha256').update(report.csv).digest('hex');
            if (request.headers['x-report-version'] !== version) return send(412,{error:'report_changed'});
            const bytes = await dailyPdf(report,input.data);
            if (!await currentAccess()) return send(401,{error:'unauthorized'});
            if (!await prepareExport('synthetic-claims-report.pdf',bytes,filters)) return;
            response.setHeader('X-Report-Version',version);
            response.setHeader('Content-Type','application/pdf');
            response.setHeader('Content-Disposition','attachment; filename="synthetic-claims-report.pdf"');
            return response.end(bytes);
          }
          return csv('synthetic-claims-report', report.csv, filters);
        } catch {
          return send(409, { error: 'unverified_totals' });
        }
      }
      if (
        local?.registeredReport &&
        request.method === 'GET' &&
        (path === '/api/registered-report' || path === '/api/registered-report.csv')
      ) {
        if (!allowed(role, 'register_employer')) return send(403, { error: 'permission_denied' });
        const params = new URLSearchParams(request.url?.slice(path.length));
        const input = (
          path === '/api/registered-report' ? RegisteredQuery : RegisteredDownload
        ).safeParse(Object.fromEntries(params));
        if (!input.success || params.size !== new Set(params.keys()).size)
          return send(400, { error: 'invalid_batch' });
        const { batch } = input.data;
        const group = 'group' in input.data ? input.data.group : undefined;
        try {
          const { baseline, from, through } = input.data;
          const period = from && through ? { from, through } : undefined;
          const matchesPeriod = (r: RegisteredReport) =>
            r.period?.from === from && r.period?.through === through;
          const result = await readForSession(
            baseline
              ? local.registeredComparison?.(batch, baseline, period)
              : local.registeredReport(batch, period),
          );
          if (!result) return;
          const value = result.data;
          if (!value) return send(404, { error: 'batch_unavailable' });
          const snapshot = baseline
            ? RegisteredComparison.parse(value)
            : RegisteredReport.parse(value);
          const report = 'current' in snapshot ? snapshot.current : snapshot;
          if (
            report.batch !== batch ||
            !matchesPeriod(report) ||
            ('baseline' in snapshot && !matchesPeriod(snapshot.baseline)) ||
            ('baseline' in snapshot && snapshot.baseline.batch !== baseline)
          )
            throw Error('BATCH_MISMATCH');
          // The digest identifies aggregate figures only. Access is checked on every request.
          const version = createHash('sha256').update(JSON.stringify(snapshot)).digest('hex');
          if (path === '/api/registered-report') {
            response.setHeader('X-Report-Version', version);
            return send(200, snapshot);
          }
          if ('version' in input.data && input.data.version && input.data.version !== version)
            return send(412, { error: 'report_changed' });
          const matched = report.groups.filter((row) => !group || row.group === group);
          if (!matched.length) return send(404, { error: 'empty_report' });
          const sites = 'detail' in input.data && input.data.detail === 'sites';
          const prefix = sites ? 'registered-sites-' : 'registered-';
          return csv(
            prefix + (group ?? 'groups') + '-' + batch + (period ? '-' + from + '-' + through : ''),
            registeredCsv(matched, sites), JSON.stringify({...input.data, version}),
          );
        } catch {
          return send(409, { error: 'unverified_totals' });
        }
      }
      if (
        request.method === 'GET' &&
        (path === '/api/sample-report' || path === '/api/sample-report.csv')
      ) {
        const params = new URLSearchParams(request.url?.slice(path.length));
        const parsed = ReportRequest.safeParse(Object.fromEntries(params));
        if (!parsed.success || params.size !== new Set(params.keys()).size)
          return send(400, { error: 'invalid_report' });
        if (!mayPreviewReport(role, parsed.data)) return send(403, { error: 'permission_denied' });
        const q = parsed.data;
        const report = sampleReport(q);
        if (!(await currentAccess())) return send(401, { error: 'unauthorized' });
        const agreement = JSON.stringify(reportAgreement(report));
        const scope = createHash('sha256').update(agreement).digest('hex');
        const version = createHash('sha256').update(JSON.stringify(report)).digest('hex');
        if (path === '/api/sample-report.csv') {
          if (!report.totals.claims) return send(404, { error: 'empty_report' });
          // These preconditions identify a snapshot. They never grant access.
          if (
            request.headers['x-report-agreement'] !== scope ||
            request.headers['x-report-version'] !== version
          ) return send(412, { error: 'report_changed' });
          response.setHeader('X-Report-Agreement', scope);
          response.setHeader('X-Report-Version', version);
          const name = ['synthetic', q.group, q.audience, q.site, q.basis, q.from, q.through].join(
            '-',
          );
          const grant = reportAgreement(report);
          return csv(name, reportCsv(report), JSON.stringify({...q,agreement:scope,version}),grant.recipient,grant.purpose);
        }
        response.setHeader('X-Report-Agreement', scope);
        response.setHeader('X-Report-Version', version);
        return send(200, report);
      }
      if (local?.audit && request.method === 'GET' && request.url?.split('?')[0] === '/api/audit') {
        if (!['admin', 'observer', 'sandbox'].includes(role))
          return send(403, { error: 'permission_denied' });
        const filter = AuditFilter.safeParse(
          Object.fromEntries(new URLSearchParams(request.url.split('?')[1])),
        );
        if (!filter.success) return send(400, { error: 'invalid_filter' });
        const result = await readForSession(local.audit(filter.data));
        if (!result) return;
        return send(200, AuditPage.parse(result.data));
      }
      if (request.method === 'POST' && request.url === '/api/route-check') {
        if (
          !allowed(role, 'configure') ||
          request.headers['x-synthetic-run'] !== '1' ||
          request.headers['content-type'] !== 'application/json'
        )
          return send(403, { error: 'permission_denied' });
        let body = '';
        for await (const chunk of request) {
          body += chunk;
          if (body.length > 16384) return send(413, { error: 'too_large' });
        }
        let parsed;
        try {
          parsed = JSON.parse(body);
        } catch {
          return send(400, { error: 'invalid_profile' });
        }
        const check = RouteCheck.safeParse(parsed);
        if (!check.success) return send(400, { error: 'invalid_profile' });
        if (!(await maySubmit())) return;
        if (!local?.settingsRevision) return send(503, { error: 'settings_unavailable' });
        if (testing) return send(409, { error: 'busy' });
        const { requestId, revision, flow, profiles } = check.data;
        testing = true;
        try {
          if ((await local.settingsRevision()) !== revision)
            return send(409, { error: 'settings_changed' });
          const draftDigest = await routeDraftDigest(profiles);
          const steps = await routeProbe(flow, profiles[flow]);
          const current = await local.settingsRevision();
          if (!(await currentAccess())) return send(401, { error: 'unauthorized' });
          if (current !== revision) return send(409, { error: 'settings_changed' });
          return send(200, RouteCheckResult.parse({
            requestId, revision, flow, draftDigest, offline: true, steps, at: new Date().toISOString(),
          }));
        } catch {
          return send(503, { error: 'probe_failed' });
        } finally {
          testing = false;
        }
      }
      if (request.url === '/api/prior-claims') {
        if (role !== 'reviewer' && role !== 'sandbox') return send(403, { error: 'permission_denied' });
        if (request.method !== 'POST') return send(405, { error: 'search_only' });
        if (request.headers['content-type'] !== 'application/json' ||
            request.headers['x-synthetic-run'] !== '1') return send(403, { error: 'synthetic_only' });
        if (!local?.priorClaims) return send(503, { error: 'unavailable' });
        let body = '';
        for await (const chunk of request) {
          body += chunk;
          if (body.length > 512) return send(413, { error: 'too_large' });
        }
        try {
          const query = PriorSearch.parse(JSON.parse(body));
          const result = await readForSession(local.priorClaims(query));
          if (!result) return;
          return send(200, PriorResults.parse(result.data));
        } catch {
          return send(409, { error: 'comparison_unavailable' });
        }
      }
      if (request.url === '/api/patients/search') {
        if (!allowed(role, 'register_employer')) return send(403, { error: 'permission_denied' });
        if (request.method !== 'POST') return send(405, { error: 'search_only' });
        if (request.headers['content-type'] !== 'application/json' ||
            request.headers['x-synthetic-run'] !== '1') return send(403, { error: 'synthetic_only' });
        let body = '';
        request.setEncoding('utf8');
        for await (const chunk of request) {
          body += chunk;
          if (body.length > 2048) return send(413, { error: 'too_large' });
        }
        let query;
        try {
          query = RegistryQuery.parse(JSON.parse(body));
        } catch {
          return send(400, { error: 'invalid_filter' });
        }
        if (!local?.registryPage) return send(503, { error: 'unavailable' });
        try {
          const result = await readForSession(local.registryPage(query));
          if (!result) return;
          return send(200, checkedRegistryPage(query, result.data));
        } catch (error) {
          if (error instanceof Error && error.message === 'REGISTRY_CHANGED')
            return send(409, { error: 'registry_changed' });
          return send(409, { error: 'registry_unavailable' });
        }
      }
      if (request.url === '/api/patients' || request.url?.startsWith('/api/patients?')) {
        if (!allowed(role, 'register_employer')) return send(403, { error: 'permission_denied' });
        if (request.method !== 'GET') return send(405, { error: 'read_only' });
        const claimId = request.url === '/api/patients'
          ? undefined
          : request.url.match(/^\/api\/patients\?claim=([^&]+)$/)?.[1] ?? '';
        if (claimId !== undefined && !RegistryClaimId.safeParse(claimId).success)
          return send(400, { error: 'invalid_claim' });
        if (!local?.patients) return send(503, { error: 'unavailable' });
        try {
          const result = await readForSession(local.patients(claimId));
          if (!result) return;
          const people = ClaimsPatients.parse(result.data);
          if (claimId !== undefined && people.length > 0 &&
              (people.length !== 1 || people[0]!.claims.filter((c) => c.id === claimId).length !== 1))
            return send(409, { error: 'registry_unavailable' });
          return send(200, people);
        } catch {
          return send(409, { error: 'registry_unavailable' });
        }
      }
      if (local?.employers && request.method === 'GET' && request.url === '/api/employers') {
        if (!allowed(role, 'register_employer')) return send(403, { error: 'permission_denied' });
        try {
          const result = await readForSession(local.employers());
          if (!result) return;
          return send(200, EmployerDirectory.parse(result.data));
        } catch (error) {
          if (error instanceof Error && error.message === 'EMPLOYER_EVIDENCE_MISMATCH')
            return send(409, { error: 'employer_history' });
          throw error;
        }
      }
      if (local?.overview && local.operate && request.url === '/api/operations') {
        if (request.method === 'GET') {
          const result = await verifiedRead(
            'review_queue',
            () => overviews(scope(), async () =>
              Overview.parse({ ...(await local.overview!(withCoverage, role === 'finance', ['admin','finance','sandbox'].includes(role))), role }),
            ),
            currentAccess,
          );
          if (response.destroyed) return;
          if (result.state === 'expired') return send(401, { error: 'unauthorized' });
          if (result.state === 'invalid') return send(409, { error: 'unverified_queue' });
          if (result.state === 'unavailable') return send(503, { error: 'queue_read_unavailable' });
          return send(200, result.data);
        }
        if (request.method === 'POST') {
          if (
            request.headers['content-type'] !== 'application/json' ||
            request.headers['x-synthetic-run'] !== '1'
          )
            return send(403, { error: 'synthetic_only' });
          let body = '';
          for await (const chunk of request) {
            body += chunk;
            if (body.length > 16384) return send(413, { error: 'too_large' });
          }
          let command;
          try {
            command = OpsCommand.parse(JSON.parse(body));
          } catch {
            return send(400, { error: 'invalid_request' });
          }
          if (!allowed(role, command.action)) return send(403, { error: 'permission_denied' });
          if (!(await maySubmit())) return;
          const finance = allowed('finance', command.action);
          try {
            if (finance) await local.operate(command, attribution, currentAccess);
            else await local.operate(command, attribution);
          } catch (error) {
            if (finance && error instanceof Error && error.message === 'SERVICE_DENIED')
              return send(401, { error: 'unauthorized' });
            if (error instanceof Error && error.message === 'FORBIDDEN')
              return send(403, { error: 'permission_denied' });
            return send(409, conflict(error, 'operation_conflict'));
          }
          return send(200, { ok: true });
        }
      }
      if(path==='/api/plan-manager'){
        // Only a trusted server composition can enable independent employee review.
        const comparisonReviewer = role==='admin' && !!employee && comparisonReviewers.has(employee.employeeId);
        response.setHeader('Cache-Control','no-store');
        if(!withCoverage) return send(403,{error:'permission_denied'});
        if(!local?.planLibrary||!local.planFinding||!local.planChange) return send(503,{error:'unavailable'});
        if(request.method==='GET'){
          const query=new URLSearchParams(request.url?.slice(path.length));
          if(query.has('history')){
            const claim=RegistryClaimId.safeParse(query.get('history'));
            if(query.size!==1||!claim.success)return send(400,{error:'invalid_claim'});
            if(!local.planHistory)return send(503,{error:'unavailable'});
            try{
              const result=await readForSession(local.planHistory(claim.data,role));
              if(result){
                const saved=ClaimPlanHistory.parse(result.data);
                if(saved.claim!==claim.data)throw Error('STALE');
                return send(200,saved);
              }
              return;
            }catch{return send(409,{error:'unavailable'});}
          }
          if(query.size===1 && query.get('rechecks')==='held'){
            if(!local.planReassessments) return send(503,{error:'unavailable'});
            try{
              const result=await readForSession(local.planReassessments(role));
              if(result) return send(200,PlanReassessments.parse(result.data));
              return;
            }catch{return send(409,{error:'unavailable'});}
          }
          if(query.has('impact') || query.has('decision')){
            if(role!=='sandbox' && !comparisonReviewer) return send(403,{error:'permission_denied'});
            const historical=query.has('decision');
            const target=RegistryClaimId.safeParse(query.get(historical?'decision':'impact'));
            const download=historical && query.get('format')==='csv';
            if(query.size!==(download?2:1)||!target.success) return send(400,{error:'invalid_request'});
            try{
              if(historical){
                if(!local.planDecision) return send(503,{error:'unavailable'});
                const result=await readForSession(local.planDecision(target.data,role,attribution));
                if(result){
                  const saved=PlanDecisionEvidence.parse(result.data);
                  if(saved.decision.id!==target.data) throw Error('DECISION_MISMATCH');
                  if(download) return csv('plan-review-'+target.data,planDecisionCsv(saved));
                  return send(200,saved);
                }
                return;
              }
              if(!local.planImpact) return send(503,{error:'unavailable'});
              const result=await readForSession(local.planImpact(target.data,role,attribution));
              if(result) return send(200,PlanPreview.parse(result.data));
              return;
            }catch{return send(409,{error:'unavailable'});}
          }
          const claim=RegistryClaimId.safeParse(query.get('claim'));
          if(query.size && (!claim.success||query.size!==1)) return send(400,{error:'invalid_claim'});
          try {
            if(claim.success){
              const result=await readForSession(local.planFinding(claim.data,role));
              if(result) return send(200,PlanFinding.parse(result.data));
            }else{
              const result=await readForSession(local.planLibrary());
              if(result) return send(200,PlanLibrary.parse({...result.data,comparisonReviewer}));
            }
            return;
          } catch {return send(409,{error:'unavailable'});}
        }
        if(request.method!=='POST') return send(405,{error:'unsupported'});
        if(request.headers['content-type']!=='application/json'||request.headers['x-synthetic-run']!=='1')
          return send(403,{error:'synthetic_only'});
        let body='';
        for await(const chunk of request){ body+=chunk; if(body.length>2048) return send(413,{error:'too_large'}); }
        let change:PlanChange;
        try{change=PlanChange.parse(JSON.parse(body));}catch{return send(400,{error:'invalid_plan'});}
        if(role!=='sandbox' && !(comparisonReviewer && (change.action==='publish'||change.action==='reject')) && !(role==='benefits' && change.action==='propose') &&
          !(change.action==='link' && (role==='benefits'||role==='reviewer'))) return send(403,{error:'permission_denied'});
        const stillAuthorized = async () => (await currentAccess()) &&
          (!comparisonReviewer || comparisonReviewers.has(employee!.employeeId));
        if (!(await stillAuthorized())) return send(401, { error: 'unauthorized' });
        try {
          const saved = await local.planChange(change, role, attribution, stillAuthorized);
          if (!(await stillAuthorized())) return send(401, { error: 'unauthorized' });
          return send(200, PlanEvent.parse(saved));
        } catch (error) {
          if (response.destroyed) return;
          if ((error instanceof Error && error.message === 'SERVICE_DENIED') || !(await stillAuthorized()))
            return send(401, { error: 'unauthorized' });
          return send(409, { error: error instanceof Error && error.message === 'OVERLAP' ? 'overlap' : 'conflict' });
        }
      }
      if (request.url === '/api/workflows') {
        response.setHeader('Cache-Control','no-store');
        if (role !== 'admin' && role !== 'sandbox') return send(403,{error:'permission_denied'});
        if (request.method !== 'GET') return send(405,{error:'read_only'});
        try {
          const result = await readForSession(workflows());
          if (result) return send(200,result.data);
          return;
        } catch { return send(503,{error:'workflows_unavailable'}); }
      }
      if (request.url === '/api/review-history.csv') {
        if (request.method !== 'POST') return send(405,{error:'confirmation_required'});
        if (!local?.reviewTimeline || !['admin','observer','sandbox'].includes(role) ||
            (!employee && role!=='sandbox') || (!displayed && !employee) ||
            request.headers['content-type'] !== 'application/json' ||
            request.headers['x-synthetic-run'] !== '1') return send(403,{error:'permission_denied'});
        let body = '';
        for await (const chunk of request) {
          body += chunk;
          if (body.length > 2048) return send(413,{error:'too_large'});
        }
        let target: TimelineRequest;
        try { target = TimelineRequest.parse(JSON.parse(body)); }
        catch { return send(400,{error:'invalid_scope'}); }
        if (!(await maySubmit())) return;
        try {
          const result = await readForSession(local.reviewTimeline(target,role,attribution));
          if (result) {
            response.setHeader('X-Report-Version', createHash('sha256').update(result.data).digest('hex'));
            return csv((target.lifecycle ? 'claim-history-' : 'review-history-') + target.claim, result.data);
          }
        } catch { return send(412,{error:'unverified_history'}); }
        return;
      }
      if (request.url === '/api/posting-audit.csv') {
        if (request.method !== 'POST') return send(405,{error:'confirmation_required'});
        if (!employee || role !== 'finance' || !displayed ||
            request.headers['content-type'] !== 'application/json' ||
            request.headers['x-synthetic-run'] !== '1') return send(403,{error:'permission_denied'});
        const monitor = assignedMonitor(employee);
        if (!monitor?.prepareAudit) return send(403,{error:'permission_denied'});
        let body = '';
        for await (const chunk of request) {
          body += chunk;
          if (body.length > 2048) return send(413,{error:'too_large'});
        }
        let scope: PostingAuditRequest;
        try { scope = PostingAuditRequest.parse(JSON.parse(body)); }
        catch { return send(400,{error:'invalid_scope'}); }
        if (!(await maySubmit())) return;
        try {
          const result = await readForSession(monitor.prepareAudit(scope,employee,currentAccess));
          if (result) return csv('posting-audit-'+scope.key,result.data.csv);
        } catch (error) {
          if (error instanceof Error && error.message === 'SERVICE_DENIED')
            return send(403,{error:'permission_denied'});
          return send(412,{error:'unverified_history'});
        }
        return;
      }
      if (request.url === '/api/service-monitor') {
        const monitor = employee && assignedMonitor(employee);
        if (!monitor || !displayed || !employee) return send(403, {error:'permission_denied'});
        response.setHeader('Cache-Control','no-store');
        let command: ServiceCommand | undefined;
        if (request.method === 'POST') {
          if (request.headers['content-type'] !== 'application/json' || request.headers['x-synthetic-run'] !== '1')
            return send(403,{error:'synthetic_only'});
          let body = '';
          for await (const chunk of request) {
            body += chunk;
            if (body.length > 2048) return send(413,{error:'too_large'});
          }
          try { command=ServiceCommand.parse(JSON.parse(body)); }
          catch {return send(400,{error:'invalid_decision'});}
          if (!(await maySubmit())) return;
        } else if (request.method !== 'GET') return send(405,{error:'invalid_method'});
        try {
          const result=await readForSession(monitor(command,currentAccess));
          if (result) return send(200, ServiceBoard.parse(result.data));
        } catch (error) {
          if(error instanceof Error && error.message==='SERVICE_CHANGED')return send(409,{error:'stale'});
          if(error instanceof Error && error.message==='SERVICE_DENIED')return send(403,{error:'permission_denied'});
          return send(503,{error:'unavailable'});
        }
        return;
      }
      if (request.url === '/api/edi-certification') {
        if (role !== 'sandbox' && role !== 'admin') return send(403, { error: 'permission_denied' });
        if (!local?.certificationLog || !local.saveCertification) return send(503, { error: 'unavailable' });
        if (request.method === 'GET') {
          try {
            const result = await readForSession(local.certificationLog());
            if (result) return send(200, CertificationLog.parse(result.data));
          } catch {
            return send(503, { error: 'edi_history_unverified' });
          }
          return;
        }
        if (request.method !== 'POST') return send(405, { error: 'invalid_method' });
        if (request.headers['content-type'] !== 'application/json' ||
            request.headers['x-synthetic-run'] !== '1') return send(403, { error: 'synthetic_only' });
        let body = '';
        for await (const chunk of request) {
          body += chunk;
          if (body.length > 8192) return send(413, { error: 'too_large' });
        }
        let change: Certification;
        try { change = Certification.parse(JSON.parse(body)); }
        catch { return send(400, { error: 'invalid_draft' }); }
        if (!(await maySubmit())) return;
        try {
          const saved = await local.saveCertification(change, role, attribution);
          if (!(await currentAccess())) return send(401, { error: 'unauthorized' });
          return send(200, CertificationLog.parse(saved));
        } catch (error) {
          if (error instanceof Error && error.message === 'STALE_EDI_DRAFT')
            return send(409, { error: 'stale_draft' });
          if (error instanceof Error && error.message === 'INVALID_EVIDENCE') return send(400, { error: 'invalid_evidence' });
          return send(503, { error: 'save_unverified' });
        }
      }
      if (request.url === '/api/edi-drafts') {
        if (role !== 'sandbox' && role !== 'admin') return send(403, { error: 'permission_denied' });
        if (!local?.ediVersions || !local.saveEdi) return send(503, { error: 'unavailable' });
        if (request.method === 'GET') {
          try {
            const result = await readForSession(local.ediVersions());
            if (result) return send(200, EdiLibrary.parse(result.data));
          } catch {
            return send(503, { error: 'edi_history_unverified' });
          }
          return;
        }
        if (request.method !== 'POST') return send(405, { error: 'invalid_method' });
        if (request.headers['content-type'] !== 'application/json' ||
            request.headers['x-synthetic-run'] !== '1') return send(403, { error: 'synthetic_only' });
        let body = '';
        for await (const chunk of request) {
          body += chunk;
          if (body.length > 8192) return send(413, { error: 'too_large' });
        }
        let change: EdiChange;
        try { change = EdiChange.parse(JSON.parse(body)); }
        catch { return send(400, { error: 'invalid_draft' }); }
        if (!(await maySubmit())) return;
        try {
          const saved = await local.saveEdi(change, role, attribution);
          if (!(await currentAccess())) return send(401, { error: 'unauthorized' });
          return send(200, EdiVersion.parse(saved));
        } catch (error) {
          if (error instanceof Error && error.message === 'STALE_EDI_DRAFT')
            return send(409, { error: 'stale_draft' });
          return send(503, { error: 'save_unverified' });
        }
      }
      if (request.url === '/api/intake-exercise') {
        if (!lab || !intake?.requestExercise || !intake.exerciseStatus)
          return send(404, { error: 'unavailable' });
        if (role !== 'sandbox') return send(403, { error: 'permission_denied' });
        if (request.method === 'POST') {
          if (request.headers['x-synthetic-run'] !== '1' || request.headers['transfer-encoding'] ||
              (request.headers['content-length'] ?? '0') !== '0')
            return send(400, { error: 'invalid_request' });
          const retry = request.headers['x-intake-retry'];
          if (retry !== undefined && (typeof retry !== 'string' || !/^[1-9][0-9]{0,8}$/.test(retry)))
            return send(400, { error: 'invalid_request' });
          if (!(await maySubmit())) return;
          await intake.requestExercise(retry === undefined ? undefined : Number(retry));
        } else if (request.method !== 'GET') return send(405, { error: 'invalid_method' });
        const result = await readForSession(intake.exerciseStatus());
        if (!result) return;
        return send(200, { state: result.data.state, attempt: result.data.attempt });
      }
      if (request.method === 'GET' && request.url === '/api/status')
        return send(200, createFrameworkStatus());
      if (path === '/api/mixed-queue') {
        if (!MixedQueue.shape.role.safeParse(role).success || (role === 'reviewer' && request.method !== 'GET'))
          return send(403,{error:'permission_denied'});
        if (request.method === 'GET') {
          if (!intake?.mixedQueue) return send(503,{error:'intake_unavailable'});
          try {
            const result = await readForSession(intake.mixedQueue(role));
            if (!result) return;
            const queue = MixedQueue.parse(result.data);
            if (queue.role !== role) throw Error('ROLE_CHANGED');
            return send(200,queue);
          } catch { return send(409,{error:'unverified_evidence'}); }
        }
        if (request.method !== 'POST') return send(405,{error:'invalid_method'});
        if (!intake?.requestMixed) return send(503,{error:'intake_unavailable'});
        if (request.headers['content-type'] !== 'application/json' || request.headers['x-synthetic-run'] !== '1')
          return send(403,{error:'synthetic_only'});
        let body = '';
        for await (const chunk of request) {
          body += chunk;
          if (body.length > 2048) return send(413,{error:'too_large'});
        }
        let command: MixedCommand;
        try { command = MixedCommand.parse(JSON.parse(body)); }
        catch { return send(400,{error:'invalid_request'}); }
        if (command.action === 'record_reply' ? !['admin','benefits'].includes(role) :
            !['pricing','finance'].includes(role)) return send(403,{error:'permission_denied'});
        return await saveEvidence(
          () => intake.requestMixed!(command, role, attribution, currentAccess), 'evidence_changed',
        );
      }
      if (path === '/api/service-site') {
        if (request.method !== 'POST') return send(405, {error:'invalid_method'});
        if (!['sandbox','reviewer','benefits'].includes(role)) return send(403, {error:'permission_denied'});
        if (!intake?.confirmSite) return send(503, {error:'intake_unavailable'});
        if (request.headers['content-type'] !== 'application/json' || request.headers['x-synthetic-run'] !== '1')
          return send(403, {error:'synthetic_only'});
        let body = '';
        for await (const chunk of request) {
          body += chunk;
          if (body.length > 2048) return send(413, {error:'too_large'});
        }
        let command: SiteConfirmation;
        try { command = SiteConfirmation.parse(JSON.parse(body)); }
        catch { return send(400, {error:'invalid_site'}); }
        return await saveEvidence(
          () => intake.confirmSite!(command, role, attribution, currentAccess), 'site_conflict',
        );
      }
      if (request.method === 'GET' && request.url?.startsWith('/api/intake/')) {
        const id = ReceiptId.safeParse(request.url.slice('/api/intake/'.length));
        if (!id.success) return send(404, { error: 'unknown_receipt' });
        if (!intake?.detail) return send(503, { error: 'intake_unavailable' });
        try {
          const result = await readForSession(intake.detail(id.data, withCoverage, role));
          if (!result) return;
          const detail = result.data;
          return send(200, detail ? ReceivedFile.parse(detail) : null);
        } catch {
          return send(503, { error: 'verification_unavailable' });
        }
      }
      if (request.method === 'GET' && request.url === '/api/intake') {
        if (!intake) return send(503, { error: 'intake_unavailable' });
        try {
          const result = await readForSession(intake.list());
          if (!result) return;
          return send(200, IntakeResponse.parse({ receipts: result.data }));
        } catch {
          return send(503, { error: 'intake_unavailable' });
        }
      }
      if (
        local?.alerts &&
        request.method === 'GET' &&
        request.url?.split('?')[0] === '/api/local-alerts'
      ) {
        const params = new URLSearchParams(request.url.slice('/api/local-alerts'.length));
        const input = AlertSettings.safeParse(Object.fromEntries(params));
        if (!input.success || params.size !== new Set(params.keys()).size)
          return send(400, { error: 'invalid_thresholds' });
        const result = await readForSession(readAlerts(scope(), input.data));
        if (!result) return;
        return send(200, result.data);
      }
      if (local?.references && local.importReference && request.url === '/api/local-references') {
        if (request.method === 'GET') {
          const result = await readForSession(local.references());
          if (!result) return;
          return send(200, result.data);
        }
        if (request.method === 'POST') {
          if (
            request.headers['content-type'] !== 'application/json' ||
            request.headers['x-synthetic-run'] !== '1'
          )
            return send(403, { error: 'synthetic_only' });
          if (!allowed(role, 'reference')) return send(403, { error: 'permission_denied' });
          const chunks: Buffer[] = [];
          let length = 0;
          for await (const chunk of request) {
            length += chunk.length;
            if (length > 131072) return send(413, { error: 'too_large' });
            chunks.push(chunk);
          }
          let value;
          try {
            value = ReferenceDraft.parse(JSON.parse(Buffer.concat(chunks).toString()));
          } catch {
            return send(400, { error: 'invalid_reference' });
          }
          return await saveEvidence(
            () => local.importReference!(value, attribution, currentAccess),
            'reference_unavailable',
            { ok: true },
          );
        }
      }
      if (local && request.method === 'GET' && request.url?.split('?')[0] === '/api/local-work') {
        const params = new URLSearchParams(request.url.slice('/api/local-work'.length));
        const filter = WorkFilter.safeParse(Object.fromEntries(params));
        if (!filter.success || params.size !== new Set(params.keys()).size)
          return send(400, { error: 'invalid_filter' });
        const result = await verifiedRead('local_work', () =>
          worklists(JSON.stringify([scope(), filter.data]), async () =>
            WorkPage.parse(await local.worklist(filter.data))), currentAccess);
        if (result.state === 'expired') return send(401, { error: 'unauthorized' });
        if (result.state === 'invalid') return send(409, { error: 'unverified_worklist' });
        if (result.state === 'unavailable') return send(503, { error: 'worklist_unavailable' });
        return send(200, result.data);
      }
      if (local && path==='/api/escalation-analysis' && request.method==='GET') {
        response.setHeader('Cache-Control','no-store');
        if (!routeRejection || !['admin','sandbox'].includes(role) || request.headers['x-synthetic-run']!=='1')
          return send(403,{error:'disabled'});
        const params=new URLSearchParams(request.url?.split('?')[1]);
        const batch=params.get('batch'), claim=params.get('claim'), version=params.get('version');
        const uuid=/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/;
        if (!batch || !claim || !uuid.test(batch) || !uuid.test(claim) || !version ||
            !/^\d+$/.test(version) || params.size!==3) return send(400,{error:'invalid_scope'});
        const snapshot=async()=>{
          if (!await currentAccess()) return;
          const run=LocalRuns.parse(await local.list(undefined,batch,withCoverage)).find(r=>r.id===batch);
          return run && escalationSnapshot(run,claim,version,role);
        };
        try {
          const before=await snapshot();
          if (!before || !await currentAccess()) return send(409,{error:'unavailable'});
          const result=await routeRejection(before.facts);
          if (JSON.stringify(before)!==JSON.stringify(await snapshot()) || !await currentAccess())
            return send(409,{error:'changed'});
          return send(200,{...result,receipt:before.receipt,previous:before.previous});
        } catch { return send(503,{error:'unavailable'}); }
      }
      if (local && path==='/api/approval-analysis' && request.method==='GET') {
        response.setHeader('Cache-Control','no-store');
        if (!compareAudit || !['admin','finance','sandbox'].includes(role) ||
            request.headers['x-synthetic-run']!=='1') return send(403,{error:'disabled'});
        const params=new URLSearchParams(request.url?.split('?')[1]);
        const batch=params.get('batch'), claim=params.get('claim');
        const uuid=/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/;
        if(!batch || !claim || !uuid.test(batch) || !uuid.test(claim)) return send(400,{error:'invalid_scope'});
        const snapshot=async()=>{
          if(!await currentAccess()) return;
          const run=LocalRuns.parse(await local.list(undefined,batch,withCoverage)).find(b=>b.id===batch);
          const row=run && !run.s3Demo && run.claims.find(c=>c.id===claim);
          if(!row || String(row.version)!==params.get('version')) return;
          return approvalFacts(row,role);
        };
        try {
          const facts=await snapshot();
          if(!facts || !await currentAccess()) return send(409,{error:'unavailable'});
          const result=await compareAudit(facts);
          if(JSON.stringify(await snapshot())!==JSON.stringify(facts) || !await currentAccess())
            return send(409,{error:'changed'});
          return send(200,result);
        } catch { return send(503,{error:'unavailable'}); }
      }
      if (local && request.method === 'GET' && path === '/api/local-runs') {
        const cursor = /^\/api\/local-runs\?(before|batch)=([0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12})$/.exec(
          request.url ?? '',
        );
        if (!cursor && request.url !== path) return send(400, { error: 'invalid_cursor' });
        const before = cursor?.[1] === 'before' ? cursor[2] : undefined;
        const batch = cursor?.[1] === 'batch' ? cursor[2] : undefined;
        const result = await verifiedRead('local_runs', () =>
          runs(JSON.stringify([scope(), before, batch]), async () =>
            LocalRuns.parse(await local.list(before, batch, withCoverage))), currentAccess);
        if (result.state === 'expired') return send(401, { error: 'unauthorized' });
        if (result.state === 'invalid') return send(409, { error: 'unverified_runs' });
        if (result.state === 'unavailable') return send(503, { error: 'local_runs_unavailable' });
        return send(200, result.data);
      }
      if (local && request.url === '/api/local-runs') {
        if (request.method === 'POST') {
          if (
            request.headers['content-type'] !== 'application/json' ||
            request.headers['x-synthetic-run'] !== '1'
          )
            return send(403, { error: 'synthetic_only' });
          let body = '';
          for await (const chunk of request) {
            body += chunk;
            if (body.length > 1024) return send(413, { error: 'too_large' });
          }
          let value: unknown;
          try {
            value = JSON.parse(body);
          } catch {
            return send(400, { error: 'invalid_request' });
          }
          // Dated replies include the original request and verified provision IDs.
          // An assisted update carries one additional UUID linking the signed review.
          const fields = value && typeof value === 'object' ? value : {};
          const limit = 'supportCheck' in fields || 'planCheck' in fields ? 1024
            : 'investigation' in fields && 'reviewId' in fields ? 512 + 50 : 512;
          if (body.length > limit) return send(413, { error: 'too_large' });
          const input = LocalCommand.safeParse(value);
          if (!input.success) return send(400, { error: 'invalid_request' });
          if (!allowed(role, input.data.action)) return send(403, { error: 'permission_denied' });
          if (!(await maySubmit())) return;
          const recheck = input.data.action === 'refer_exchange' || allowed('reviewer', input.data.action) || allowed('finance', input.data.action);
          try {
            if (recheck) await local.command(input.data, role, attribution, currentAccess);
            else await local.command(input.data, role, attribution);
          } catch (error) {
            if (recheck) {
              if (response.destroyed) return;
              if (error instanceof Error && error.message === 'SERVICE_DENIED')
                return send(401, { error: 'unauthorized' });
              if (!(await maySubmit())) return;
            }
            if (error instanceof Error && ['ROLE_DENIED', 'FORBIDDEN'].includes(error.message))
              return send(403, { error: 'permission_denied' });
            return send(409, conflict(error, 'command_conflict'));
          }
          if (recheck && !(await maySubmit())) return;
          return send(200, { ok: true });
        }
      }
      if (preview && request.url === '/api/preview') {
        if (request.method === 'GET') return send(200, preview.list());
        if (request.method === 'POST') {
          if (
            request.headers['content-type'] !== 'application/json' ||
            request.headers['x-claims-preview'] !== '1'
          )
            return send(403, { error: 'preview_only' });
          let body = '';
          for await (const chunk of request) {
            body += chunk;
            if (body.length > 512) return send(413, { error: 'too_large' });
          }
          let input: unknown;
          try {
            input = JSON.parse(body);
          } catch {
            return send(400, { error: 'invalid_request' });
          }
          const command = ReviewCommand.safeParse(input);
          if (!command.success) return send(400, { error: 'invalid_request' });
          if (!preview.update(command.data)) return send(409, { error: 'invalid_transition' });
          return send(200, preview.list());
        }
      }
      send(404, { error: { code: 'not_found' } });
    } catch {
      send(500, { error: 'preview_unavailable' });
    }
  });
  api.once('close', rehearsal.close);
  return api;
}
