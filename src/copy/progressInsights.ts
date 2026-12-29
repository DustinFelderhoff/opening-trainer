import type { Milestone } from "../lib/activity/milestones";
import { specById } from "../lib/openingSpec";

/** Short, plain on-screen text for the progress section (each line 110 characters or fewer). */
export const progressCopy = {
  weakHeading: "Worth another look",
  weakHint: "Positions you missed lately. Three clean passes in a row clears one.",
  practise: "Practise",
  milestonesHeading: "Milestones",
  weakRow: (opening: string, wrong: string | null) =>
    wrong ? `${opening}: you often play ${wrong}` : `${opening}: needed a hint`,
  milestoneTitle(milestone: Milestone): string {
    const opening = milestone.opening ? specById(milestone.opening).title : "";
    if (milestone.id === "first-position") return "First position learned";
    if (milestone.id === "first-solid") return "First solid position";
    if (milestone.id.startsWith("family-learned:") && milestone.label) {
      return `Learned ${milestone.label} in ${opening}`;
    }
    if (milestone.id.startsWith("family-solid:") && milestone.label) {
      return `${milestone.label} is solid in ${opening}`;
    }
    const match = /^solid-(\d+):/.exec(milestone.id);
    if (match) return `${match[1]} solid positions in ${opening}`;
    return milestone.id;
  },
} as const;
