import { pgTable, serial, text, integer, real, timestamp } from "drizzle-orm/pg-core";
import { createInsertSchema } from "drizzle-zod";
import { z } from "zod/v4";
import { neuroBioEvaluationsTable } from "./neuroBioEvaluations";

export const neuroBioModelAnalysesTable = pgTable("neuro_bio_model_analyses", {
  id: serial("id").primaryKey(),
  neuroBioEvaluationId: integer("neuro_bio_evaluation_id").notNull().references(() => neuroBioEvaluationsTable.id, { onDelete: "cascade" }),
  title: text("title").notNull().default("Model Analysis"),
  codeSnippet: text("code_snippet").notNull(),
  language: text("language").notNull().default("python"),
  status: text("status").notNull().default("pending"), // pending | analyzing | complete | error
  overallTraceability: real("overall_traceability"),
  summary: text("summary"),
  // JSON: CodeSegment[] — each segment maps a model/code block to a data source,
  // citation, confidence (high|medium|low), paramSource taxonomy, issues[]
  segments: text("segments"),
  // JSON: TraceabilityRow[] — the structured traceability matrix
  traceabilityMatrix: text("traceability_matrix"),
  createdAt: timestamp("created_at").notNull().defaultNow(),
  updatedAt: timestamp("updated_at").notNull().defaultNow(),
});

export const insertNeuroBioModelAnalysisSchema = createInsertSchema(neuroBioModelAnalysesTable).omit({ id: true, createdAt: true, updatedAt: true });
export type InsertNeuroBioModelAnalysis = z.infer<typeof insertNeuroBioModelAnalysisSchema>;
export type NeuroBioModelAnalysis = typeof neuroBioModelAnalysesTable.$inferSelect;
