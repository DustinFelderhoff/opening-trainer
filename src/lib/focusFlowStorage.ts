import {
  emptyFocusFlowState,
  readFocusFlowState,
  type FocusFlowState,
} from "./focusFlow";
import { getMetaValue, setMetaValue } from "./storage";

export const FOCUS_FLOW_META_KEY = "focusFlow";

/** Loads meta["focusFlow"], validating the value and falling back to empty state. */
export async function loadFocusFlowState(): Promise<FocusFlowState> {
  try {
    const value = await getMetaValue(FOCUS_FLOW_META_KEY);
    return readFocusFlowState(value);
  } catch {
    return emptyFocusFlowState();
  }
}

/** Persists the Focus flow state without touching progress or other meta keys. */
export async function saveFocusFlowState(state: FocusFlowState): Promise<void> {
  await setMetaValue(FOCUS_FLOW_META_KEY, state);
}
