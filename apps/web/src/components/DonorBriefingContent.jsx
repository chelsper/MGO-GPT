import "./DonorBriefing.css";

export default function DonorBriefingContent({ sections, intro, emptyText, note, children }) {
  return <>
    <p className="donor-briefing__intro">{intro}</p>
    {sections.length ? <dl className="donor-briefing__sections">
      {sections.map(section => <div key={section.key}>
        <dt>{section.title}</dt>
        <dd><p>{section.text}</p>{section.details}{section.source && <small>{section.source}</small>}</dd>
      </div>)}
    </dl> : <p>{emptyText}</p>}
    {children}
    <p className="donor-briefing__note">{note}</p>
  </>;
}
