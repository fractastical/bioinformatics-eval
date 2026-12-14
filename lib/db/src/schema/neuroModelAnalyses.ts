import { pgTable, serial, text, integer, real, timestamp } from "drizzle-orm/pg-core";
import { createInsertSchema } from "drizzle-zod";
import { z } from "zod/v4";
import { neuroEvaluationsTable } from "./neuroEvaluations";

export const neuroModelAnalysesTable = pgTable("neuro_model_analyses", {
  id: serial("id").primaryKey(),
  neuroEvaluationId: integer("neuro_evaluation_id").notNull().references(() => neuroEvaluationsTable.id, { onDelete: "cascade" }),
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

export const insertNeuroModelAnalysisSchema = createInsertSchema(neuroModelAnalysesTable).omit({ id: true, createdAt: true, updatedAt: true });
export type InsertNeuroModelAnalysis = z.infer<typeof insertNeuroModelAnalysisSchema>;
export type NeuroModelAnalysis = typeof neuroModelAnalysesTable.$inferSelect;
