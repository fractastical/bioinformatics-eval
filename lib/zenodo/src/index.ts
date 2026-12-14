export { ZenodoClient, type ZenodoClientConfig } from "./client";
export {
  validateForPublish,
  passesDraftGate,
  passesPublishGate,
  reviewMerit,
  MERIT_CHECKLIST,
  OPUS_MODEL,
} from "./gate";
export type {
  ZenodoDeposition,
  ZenodoFile,
  ZenodoMetadata,
  OpusVerdict,
  MeritReview,
  MeritCheck,
  MeritStatus,
} from "./types";
