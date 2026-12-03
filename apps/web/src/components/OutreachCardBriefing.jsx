import { useEffect, useRef, useState } from "react";
import OutreachDonorBriefing from "./OutreachDonorBriefing";

// Fetch saved detail only as a card approaches the viewport, not for the whole list.
export default function OutreachCardBriefing({ active = true, ...props }) {
  const container = useRef(null);
  const [visible, setVisible] = useState(false);
  useEffect(() => {
    if (visible) return;
    if (typeof IntersectionObserver === "undefined") {
      setVisible(true);
      return;
    }
    const observer = new IntersectionObserver(entries => {
      if (entries.some(entry => entry.isIntersecting)) {
        setVisible(true);
        observer.disconnect();
      }
    }, { rootMargin: "200px" });
    observer.observe(container.current);
    return () => observer.disconnect();
  }, [visible]);
  return <div ref={container}>
    <OutreachDonorBriefing {...props} active={active && visible} />
  </div>;
}
