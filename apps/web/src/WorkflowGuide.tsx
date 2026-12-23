export type Guide = {
  group: string;
  summary: string;
  steps: [string, string, string][];
  question: string;
  yes: string;
  no: string;
  evidence: string[];
};

export function WorkflowGuide({
  title,
  guide,
  revision,
  status,
}: {
  title: string;
  guide: Guide;
  revision: string;
  status: React.ReactNode;
}) {
  return (
    <div className="flow-guide">
      <div className="fg-meta">
        <span>{guide.group}</span>
        <span>{status}</span>
      </div>
      <h3>{title}</h3>
      <p>{guide.summary}</p>
      <div className="fg-path">
        {guide.steps.map(([owner, action, detail], i) => (
          <div className="fg-step" key={action}>
            <div className="fg-owner">
              <span>0{i + 1}</span>
              {owner}
            </div>
            <h4>{action}</h4>
            <p>{detail}</p>
          </div>
        ))}
      </div>
      <div className="fg-question">{guide.question}</div>
      <div className="fg-answers">
        <div>
          <b>Yes · Continue</b>
          <p>{guide.yes}</p>
        </div>
        <div>
          <b>No · Follow up</b>
          <p>{guide.no}</p>
        </div>
      </div>
      <div className="fg-proof">
        <b>Evidence</b>
        {guide.evidence.map((e) => (
          <span key={e}>{e}</span>
        ))}
      </div>
      <div className="fg-revision">Revision {revision.slice(0, 10)} · Internal review</div>
    </div>
  );
}
