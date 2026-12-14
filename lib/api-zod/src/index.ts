export * from "./generated/api";
export * from "./generated/types";
// Query-param schemas are emitted under the same name as BOTH a zod value
// (generated/api) and a TS type (generated/types); star-exporting both is
// ambiguous (TS2308). We never consume the param *values*, so explicitly
// re-export the *types* — an explicit named export overrides the star exports
// and resolves the ambiguity. Add new *Params names here as routes gain query
// params.
export type {
  GetPaperParams,
  PublishPaperParams,
  ReviewPaperParams,
  ValidatePaperParams,
} from "./generated/types";
