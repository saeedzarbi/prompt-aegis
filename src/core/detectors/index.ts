import type { Detector } from "../types";
import { piiDetectors } from "./pii";
import { secretDetectors } from "./secrets";

export * from "./context";
export * from "./denylist";
export * from "./encoded";
export * from "./pii";
export * from "./secrets";

export const defaultDetectors: Detector[] = [...secretDetectors, ...piiDetectors];
