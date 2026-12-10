import { PinIcon } from "@/components/icons";

/** A small mark for a memory that is sent with every reply. */
export function EveryReplyMark() {
  return (
    <span className="inline-flex items-center gap-1 rounded-full border border-accent-line bg-accent-soft px-2 py-0.5 text-xs font-medium whitespace-nowrap text-accent-text">
      <PinIcon size={12} />
      Every reply
    </span>
  );
}
