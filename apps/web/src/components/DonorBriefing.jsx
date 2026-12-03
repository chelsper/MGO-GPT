import { buildDonorBriefing } from "@/utils/donorBriefing";
import { briefingDraftContext } from "@/utils/outreachDrafts";
import OutreachDraft from "./OutreachDraft";
import DonorBriefingContent from "./DonorBriefingContent";

export default function DonorBriefing(props) {
  const sections = buildDonorBriefing(props);
  return <section className="donor-briefing" aria-label="Donor briefing">
    <DonorBriefingContent sections={sections}
      intro="A quick read of the information already saved for this constituent."
      emptyText="There isn't enough saved information for a briefing yet."
      note="Saved records may not include recent changes in NXT. Only available details are shown." />
    <OutreachDraft key={`${props.draftScope || ""}:${props.constituentId}`} label="Prepare for a meeting"
      context={briefingDraftContext({ constituentId: props.constituentId, name: props.name, sections })} />
  </section>;
}
