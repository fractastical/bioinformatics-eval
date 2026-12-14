import { pgTable, serial, text, integer, real, timestamp } from "drizzle-orm/pg-core";
import { createInsertSchema } from "drizzle-zod";
import { z } from "zod/v4";

export const neuroBioEvaluationsTable = pgTable("neuro_bio_evaluations", {
  id: serial("id").primaryKey(),
  title: text("title").notNull(),
  paperUrl: text("paper_url"),
  pdfFilename: text("pdf_filename"),
  extractedText: text("extracted_text"),
  status: text("status").notNull().default("pending"), // pending | analyzing | complete | error

  // 7-dimension biohybrid rubric scores (0-100 normalized). Dimension keys are
  // shared with the neuro rubric so the eval-core contract maps 1:1 onto columns.
  overallScore: real("overall_score"),
  // Dim 1: Data, Stimulus & Recording Disclosure (weight 0.15)
  dataStimulusScore: real("data_stimulus_score"),
  // Dim 2: Dataset/Model Resolvability (weight 0.12)
  modelResolvabilityScore: real("model_resolvability_score"),
  // Dim 3: Platform, Simulator & Code Availability (weight 0.12)
  simulatorCodeScore: real("simulator_code_score"),
  // Dim 4: Protocol/Model-to-Code Traceability (weight 0.15)
  modelTraceabilityScore: real("model_traceability_score"),
  // Dim 5: Culture & Neural Model Spec Clarity (weight 0.14)
  modelSpecScore: real("model_spec_score"),
  // Dim 6: Reproducibility Package Quality (weight 0.07)
  reproPackageScore: real("repro_package_score"),
  // Dim 7: Biohybrid Information-Processing / Representation Rigor (weight 0.25)
  neuralCodingScore: real("neural_coding_score"),

  // Rubric version that produced the scores above (e.g. "0.1.0").
  rubricVersion: text("rubric_version"),

  summary: text("summary"),
  dataSourcesFound: integer("data_sources_found"),
  datasetsFound: integer("datasets_found"),
  citationsFound: integer("citations_found"),
  findings: text("findings"),
  gaps: text("gaps"),
  recommendations: text("recommendations"),

  // Structured evidence from multi-agent pipeline
  accessions: text("accessions"),       // JSON: ResolvedAccession[]
  evidenceItems: text("evidence_items"), // JSON: EvidenceItem[]
  codeRepoUrl: text("code_repo_url"),   // Detected code repository URL

  // Structured Source-Data Sheet — JSON: SourceDataSheet (3-column electrodes +
  // sampling/cell/culture/session provenance). NeuroBioEval-specific.
  sourceData: text("source_data"),

  createdAt: timestamp("created_at").notNull().defaultNow(),
  updatedAt: timestamp("updated_at").notNull().defaultNow(),
});

export const insertNeuroBioEvaluationSchema = createInsertSchema(neuroBioEvaluationsTable).omit({ id: true, createdAt: true, updatedAt: true });
export type InsertNeuroBioEvaluation = z.infer<typeof insertNeuroBioEvaluationSchema>;
export type NeuroBioEvaluation = typeof neuroBioEvaluationsTable.$inferSelect;
