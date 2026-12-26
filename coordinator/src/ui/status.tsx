import { type Group, groupOf, type Thread } from "../shared/types";
import { Swap } from "./motion";

const LABELS: Record<Group, string> = {
  waiting: "Waiting on you",
  review: "Ready for review",
  working: "Working",
  landing: "Landing",
  queued: "Up next",
  idle: "Idle",
  resolved: "Resolved",
};

/** one mark per state, told apart by shape as well as colour */
export function StatusMark({ thread }: { thread: Thread }) {
  const group = groupOf(thread);
  return (
    <span class={`status ${group}`} role="img" aria-label={LABELS[group]} title={LABELS[group]}>
      <Swap id={group} from="scale(0.7)">
        <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true">
          {group === "working" && (
            <>
              <circle cx="8" cy="8" r="6" class="track" />
              <path d="M8 2a6 6 0 0 1 6 6" class="spin" />
            </>
          )}
          {group === "idle" && <circle cx="8" cy="8" r="6" class="dots" />}
          {group === "queued" && (
            <>
              <circle cx="8" cy="8" r="6" />
              <path d="M8 5v3.2l2 1.3" />
            </>
          )}
          {group === "waiting" && (
            <>
              <circle cx="8" cy="8" r="6.5" class="full" />
              <path d="M8 4.8v3.7M8 11h.01" class="cut" />
            </>
          )}
          {group === "resolved" && (
            <>
              <circle cx="8" cy="8" r="6.5" class="full" />
              <path d="m5.3 8.2 1.9 1.9 3.5-4" class="cut" />
            </>
          )}
          {(group === "review" || group === "landing") && (
            <>
              <circle cx="4.5" cy="4" r="1.6" />
              <circle cx="4.5" cy="12" r="1.6" />
              <circle cx="11.5" cy="12" r="1.6" />
              <path d="M4.5 5.6v4.8M11.5 10.4V6.5c0-1.5-1-2.5-2.5-2.5H7.5" />
            </>
          )}
        </svg>
      </Swap>
    </span>
  );
}
