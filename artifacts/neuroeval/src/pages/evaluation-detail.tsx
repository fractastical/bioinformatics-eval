import { useState } from "react";
import { useParams, useLocation } from "wouter";
import { 
  useGetNeuroEvaluation, 
  useDeleteNeuroEvaluation, 
  useRerunNeuroEvaluation,
  useListNeuroModelAnalyses,
  useCreateNeuroModelAnalysis,
  useGetNeuroModelAnalysis,
  getGetNeuroEvaluationQueryKey,
  getListNeuroModelAnalysesQueryKey
} from "@workspace/api-client-react";
import { useQueryClient } from "@tanstack/react-query";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Loader2, Trash2, RotateCw, FileCode, AlertCircle, Link as LinkIcon, Database, CheckCircle2, GitFork, Activity, CircuitBoard } from "lucide-react";
import { useToast } from "@/hooks/use-toast";
import { getColorForScore, getBgColorForScore } from "@/lib/score-color";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import OutreachSection from "@/components/outreach-section";

interface ModelSheetValue {
  value?: string | number | null;
  unit?: string | null;
  sourceSpan?: string | null;
  confidence?: string | null;
  caveat?: string | null;
}

interface ModelSheetExtra {
  label: string;
  value: ModelSheetValue;
}

interface ModelSheet {
  cellType?: ModelSheetValue | null;
  morphologySource?: ModelSheetValue | null;
  compartments?: ModelSheetValue | null;
  ionChannels?: ModelSheetValue | null;
  synapseModel?: ModelSheetValue | null;
  passiveProperties?: ModelSheetValue | null;
  simulator?: ModelSheetValue | null;
  integratorTimeStep?: ModelSheetValue | null;
  fittingTarget?: ModelSheetValue | null;
  modelRepository?: ModelSheetValue | null;
  extras?: ModelSheetExtra[] | null;
}

function confidenceBadgeClass(confidence?: string | null): string {
  const c = (confidence || "").toLowerCase();
  if (c === "high") return "bg-emerald-500/15 text-emerald-400";
  if (c === "medium") return "bg-amber-500/15 text-amber-400";
  if (c === "low") return "bg-red-500/15 text-red-400";
  return "bg-muted text-muted-foreground";
}

interface SourceDataValue {
  value?: string | number | null;
  unit?: string | null;
  sourceSpan?: string | null;
  confidence?: string | null;
  caveat?: string | null;
}

interface SourceDataExtra {
  label: string;
  value: SourceDataValue;
}

interface SourceDataSheet {
  platform?: SourceDataValue | null;
  electrodesPhysical?: SourceDataValue | null;
  channelsRouted?: SourceDataValue | null;
  stimulationElectrodes?: SourceDataValue | null;
  samplingRateHz?: SourceDataValue | null;
  cellSource?: SourceDataValue | null;
  cellsPlated?: SourceDataValue | null;
  cultures?: SourceDataValue | null;
  sessions?: SourceDataValue | null;
  recordingDuration?: SourceDataValue | null;
  extras?: SourceDataExtra[] | null;
}

function SourceDataRow({ label, datum, highlight }: { label: string; datum?: SourceDataValue | null; highlight?: boolean }) {
  const hasValue = datum && datum.value !== null && datum.value !== undefined && datum.value !== "";
  return (
    <div className={`grid grid-cols-12 gap-3 px-4 py-3 text-sm border-b border-border/50 last:border-0 ${highlight ? "bg-primary/[0.04]" : ""}`}>
      <div className="col-span-3 font-medium text-foreground flex items-center gap-1.5">
        {highlight && <CircuitBoard className="w-3.5 h-3.5 text-primary shrink-0" />}
        {label}
      </div>
      <div className="col-span-3 font-mono">
        {hasValue ? (
          <span className="text-foreground">
            {String(datum!.value)}{datum!.unit ? <span className="text-muted-foreground"> {datum!.unit}</span> : null}
          </span>
        ) : (
          <span className="text-muted-foreground italic">not reported</span>
        )}
      </div>
      <div className="col-span-2">
        {datum?.confidence && (
          <span className={`text-[10px] uppercase tracking-wide px-1.5 py-0.5 rounded ${confidenceBadgeClass(datum.confidence)}`}>
            {datum.confidence}
          </span>
        )}
      </div>
      <div className="col-span-4 text-xs text-muted-foreground space-y-1">
        {datum?.sourceSpan && (
          <p className="italic border-l-2 border-border pl-2 line-clamp-3">"{datum.sourceSpan}"</p>
        )}
        {datum?.caveat && (
          <p className="text-amber-400/90">⚠ {datum.caveat}</p>
        )}
      </div>
    </div>
  );
}

function SourceDataSheetCard({ sheet }: { sheet: SourceDataSheet }) {
  const generalRows: { label: string; datum?: SourceDataValue | null }[] = [
    { label: "Platform / Chip", datum: sheet.platform },
    { label: "Sampling Rate", datum: sheet.samplingRateHz },
    { label: "Cell Source", datum: sheet.cellSource },
    { label: "Cells Plated", datum: sheet.cellsPlated },
    { label: "Cultures / Chips", datum: sheet.cultures },
    { label: "Sessions", datum: sheet.sessions },
    { label: "Recording Duration", datum: sheet.recordingDuration },
  ];

  return (
    <Card className="bg-card/50 backdrop-blur-sm border-primary/20">
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <CircuitBoard className="w-5 h-5 text-primary" />
          Source-Data Sheet
        </CardTitle>
        <CardDescription>
          Extracted experimental provenance for biohybrid / wetware recordings. Electrode counts are deliberately disambiguated into three distinct quantities.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-6">
        <div className="rounded-md border border-border overflow-hidden">
          <div className="grid grid-cols-12 gap-3 px-4 py-2 text-[10px] uppercase tracking-wider text-muted-foreground bg-muted/40 font-semibold">
            <div className="col-span-3">Electrode Channel</div>
            <div className="col-span-3">Value</div>
            <div className="col-span-2">Confidence</div>
            <div className="col-span-4">Provenance</div>
          </div>
          <SourceDataRow label="Physical Electrodes" datum={sheet.electrodesPhysical} highlight />
          <SourceDataRow label="Channels Routed" datum={sheet.channelsRouted} highlight />
          <SourceDataRow label="Stimulation Electrodes" datum={sheet.stimulationElectrodes} highlight />
        </div>

        <div className="rounded-md border border-border overflow-hidden">
          <div className="grid grid-cols-12 gap-3 px-4 py-2 text-[10px] uppercase tracking-wider text-muted-foreground bg-muted/40 font-semibold">
            <div className="col-span-3">Field</div>
            <div className="col-span-3">Value</div>
            <div className="col-span-2">Confidence</div>
            <div className="col-span-4">Provenance</div>
          </div>
          {generalRows.map((row) => (
            <SourceDataRow key={row.label} label={row.label} datum={row.datum} />
          ))}
        </div>

        {Array.isArray(sheet.extras) && sheet.extras.length > 0 && (
          <div className="rounded-md border border-border overflow-hidden">
            <div className="grid grid-cols-12 gap-3 px-4 py-2 text-[10px] uppercase tracking-wider text-muted-foreground bg-muted/40 font-semibold">
              <div className="col-span-3">Additional</div>
              <div className="col-span-3">Value</div>
              <div className="col-span-2">Confidence</div>
              <div className="col-span-4">Provenance</div>
            </div>
            {sheet.extras.map((extra, i) => (
              <SourceDataRow key={`${extra.label}-${i}`} label={extra.label} datum={extra.value} />
            ))}
          </div>
        )}
      </CardContent>
    </Card>
  );
}

function ModelSheetRow({ label, datum, highlight }: { label: string; datum?: ModelSheetValue | null; highlight?: boolean }) {
  const hasValue = datum && datum.value !== null && datum.value !== undefined && datum.value !== "";
  return (
    <div className={`grid grid-cols-12 gap-3 px-4 py-3 text-sm border-b border-border/50 last:border-0 ${highlight ? "bg-primary/[0.04]" : ""}`}>
      <div className="col-span-3 font-medium text-foreground flex items-center gap-1.5">
        {highlight && <GitFork className="w-3.5 h-3.5 text-primary shrink-0" />}
        {label}
      </div>
      <div className="col-span-3 font-mono">
        {hasValue ? (
          <span className="text-foreground">
            {String(datum!.value)}{datum!.unit ? <span className="text-muted-foreground"> {datum!.unit}</span> : null}
          </span>
        ) : (
          <span className="text-muted-foreground italic">not reported</span>
        )}
      </div>
      <div className="col-span-2">
        {datum?.confidence && (
          <span className={`text-[10px] uppercase tracking-wide px-1.5 py-0.5 rounded ${confidenceBadgeClass(datum.confidence)}`}>
            {datum.confidence}
          </span>
        )}
      </div>
      <div className="col-span-4 text-xs text-muted-foreground space-y-1">
        {datum?.sourceSpan && (
          <p className="italic border-l-2 border-border pl-2 line-clamp-3">"{datum.sourceSpan}"</p>
        )}
        {datum?.caveat && (
          <p className="text-amber-400/90">⚠ {datum.caveat}</p>
        )}
      </div>
    </div>
  );
}

function ModelSheetCard({ sheet }: { sheet: ModelSheet }) {
  const provenanceRows: { label: string; datum?: ModelSheetValue | null; highlight?: boolean }[] = [
    { label: "Cell Type", datum: sheet.cellType, highlight: true },
    { label: "Morphology Source", datum: sheet.morphologySource, highlight: true },
    { label: "Compartments", datum: sheet.compartments, highlight: true },
    { label: "Ion Channels", datum: sheet.ionChannels, highlight: true },
    { label: "Fitting Target", datum: sheet.fittingTarget, highlight: true },
  ];
  const specRows: { label: string; datum?: ModelSheetValue | null }[] = [
    { label: "Synapse Model", datum: sheet.synapseModel },
    { label: "Passive Properties", datum: sheet.passiveProperties },
    { label: "Simulator", datum: sheet.simulator },
    { label: "Integrator / Time Step", datum: sheet.integratorTimeStep },
    { label: "Model Repository", datum: sheet.modelRepository },
  ];

  return (
    <Card className="bg-card/50 backdrop-blur-sm border-primary/20">
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <GitFork className="w-5 h-5 text-primary" />
          Single-Neuron Model Sheet
        </CardTitle>
        <CardDescription>
          Extracted single-neuron model provenance — morphology, ion channels, compartments, and fitting target each carry a source span and confidence.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-6">
        <div className="rounded-md border border-border overflow-hidden">
          <div className="grid grid-cols-12 gap-3 px-4 py-2 text-[10px] uppercase tracking-wider text-muted-foreground bg-muted/40 font-semibold">
            <div className="col-span-3">Provenance</div>
            <div className="col-span-3">Value</div>
            <div className="col-span-2">Confidence</div>
            <div className="col-span-4">Source</div>
          </div>
          {provenanceRows.map((row) => (
            <ModelSheetRow key={row.label} label={row.label} datum={row.datum} highlight={row.highlight} />
          ))}
        </div>

        <div className="rounded-md border border-border overflow-hidden">
          <div className="grid grid-cols-12 gap-3 px-4 py-2 text-[10px] uppercase tracking-wider text-muted-foreground bg-muted/40 font-semibold">
            <div className="col-span-3">Field</div>
            <div className="col-span-3">Value</div>
            <div className="col-span-2">Confidence</div>
            <div className="col-span-4">Source</div>
          </div>
          {specRows.map((row) => (
            <ModelSheetRow key={row.label} label={row.label} datum={row.datum} />
          ))}
        </div>

        {Array.isArray(sheet.extras) && sheet.extras.length > 0 && (
          <div className="rounded-md border border-border overflow-hidden">
            <div className="grid grid-cols-12 gap-3 px-4 py-2 text-[10px] uppercase tracking-wider text-muted-foreground bg-muted/40 font-semibold">
              <div className="col-span-3">Additional</div>
              <div className="col-span-3">Value</div>
              <div className="col-span-2">Confidence</div>
              <div className="col-span-4">Source</div>
            </div>
            {sheet.extras.map((extra, i) => (
              <ModelSheetRow key={`${extra.label}-${i}`} label={extra.label} datum={extra.value} />
            ))}
          </div>
        )}
      </CardContent>
    </Card>
  );
}

interface ComputeMetric {
  name: string;
  task?: string | null;
  value?: string | number | null;
  unit?: string | null;
  baseline?: string | null;
  ceiling?: string | null;
  method?: string | null;
  sourceSpan?: string | null;
  confidence?: string | null;
  caveat?: string | null;
}

interface RecordingMetricsSheet {
  recordingModality?: ModelSheetValue | null;
  electrodeCount?: ModelSheetValue | null;
  electrodeType?: ModelSheetValue | null;
  neuronCount?: ModelSheetValue | null;
  brainRegion?: ModelSheetValue | null;
  species?: ModelSheetValue | null;
  subjectCount?: ModelSheetValue | null;
  sessions?: ModelSheetValue | null;
  recordingDuration?: ModelSheetValue | null;
  perNeuronStats?: ModelSheetExtra[] | null;
  computeMetrics?: ComputeMetric[] | null;
  extras?: ModelSheetExtra[] | null;
}

function RecordingMetricsCard({ sheet }: { sheet: RecordingMetricsSheet }) {
  const acquisitionRows: { label: string; datum?: ModelSheetValue | null; highlight?: boolean }[] = [
    { label: "Recording Modality", datum: sheet.recordingModality, highlight: true },
    { label: "Electrodes / Channels", datum: sheet.electrodeCount, highlight: true },
    { label: "Electrode / Probe Type", datum: sheet.electrodeType },
    { label: "Neurons / Units", datum: sheet.neuronCount, highlight: true },
    { label: "Brain Region", datum: sheet.brainRegion },
    { label: "Species", datum: sheet.species },
    { label: "Subjects", datum: sheet.subjectCount },
    { label: "Sessions", datum: sheet.sessions },
    { label: "Recording Duration", datum: sheet.recordingDuration },
  ];
  const perNeuron = Array.isArray(sheet.perNeuronStats) ? sheet.perNeuronStats : [];
  const metrics = Array.isArray(sheet.computeMetrics) ? sheet.computeMetrics : [];

  return (
    <Card className="bg-card/50 backdrop-blur-sm border-primary/20">
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <Activity className="w-5 h-5 text-primary" />
          Recording &amp; Metrics Sheet
        </CardTitle>
        <CardDescription>
          Empirical data-capture specificity (electrodes, units, region), per-neuron statistics, and the quantitative computation/information metrics behind the content-rigor axis — each with a source span and confidence.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-6">
        <div className="rounded-md border border-border overflow-hidden">
          <div className="grid grid-cols-12 gap-3 px-4 py-2 text-[10px] uppercase tracking-wider text-muted-foreground bg-muted/40 font-semibold">
            <div className="col-span-3">Acquisition</div>
            <div className="col-span-3">Value</div>
            <div className="col-span-2">Confidence</div>
            <div className="col-span-4">Source</div>
          </div>
          {acquisitionRows.map((row) => (
            <ModelSheetRow key={row.label} label={row.label} datum={row.datum} highlight={row.highlight} />
          ))}
        </div>

        {perNeuron.length > 0 && (
          <div>
            <h4 className="text-xs uppercase tracking-wider text-muted-foreground font-semibold mb-2">Per-Neuron Statistics</h4>
            <div className="rounded-md border border-border overflow-hidden">
              <div className="grid grid-cols-12 gap-3 px-4 py-2 text-[10px] uppercase tracking-wider text-muted-foreground bg-muted/40 font-semibold">
                <div className="col-span-3">Statistic</div>
                <div className="col-span-3">Value</div>
                <div className="col-span-2">Confidence</div>
                <div className="col-span-4">Source</div>
              </div>
              {perNeuron.map((stat, i) => (
                <ModelSheetRow key={`${stat.label}-${i}`} label={stat.label} datum={stat.value} />
              ))}
            </div>
          </div>
        )}

        {metrics.length > 0 && (
          <div>
            <h4 className="text-xs uppercase tracking-wider text-muted-foreground font-semibold mb-2">Computation / Information Metrics</h4>
            <div className="rounded-md border border-border overflow-hidden">
              <div className="grid grid-cols-12 gap-3 px-4 py-2 text-[10px] uppercase tracking-wider text-muted-foreground bg-muted/40 font-semibold">
                <div className="col-span-4">Metric / Task</div>
                <div className="col-span-2">Value</div>
                <div className="col-span-2">Baseline</div>
                <div className="col-span-2">Ceiling</div>
                <div className="col-span-2">Confidence</div>
              </div>
              {metrics.map((m, i) => {
                const hasValue = m.value !== null && m.value !== undefined && m.value !== "";
                return (
                  <div key={`${m.name}-${i}`} className="grid grid-cols-12 gap-3 px-4 py-3 text-sm border-b border-border/50 last:border-0">
                    <div className="col-span-4">
                      <div className="font-medium text-foreground">{m.name}</div>
                      {m.task && <div className="text-xs text-muted-foreground">{m.task}</div>}
                      {m.sourceSpan && (
                        <p className="mt-1 text-xs text-muted-foreground italic border-l-2 border-border pl-2 line-clamp-2">"{m.sourceSpan}"</p>
                      )}
                      {m.method && <p className="mt-1 text-[11px] text-muted-foreground">method: {m.method}</p>}
                      {m.caveat && <p className="mt-1 text-xs text-amber-400/90">⚠ {m.caveat}</p>}
                    </div>
                    <div className="col-span-2 font-mono">
                      {hasValue ? (
                        <span className="text-foreground">{String(m.value)}{m.unit ? <span className="text-muted-foreground"> {m.unit}</span> : null}</span>
                      ) : (
                        <span className="text-muted-foreground italic">—</span>
                      )}
                    </div>
                    <div className="col-span-2 font-mono text-muted-foreground">{m.baseline || "—"}</div>
                    <div className="col-span-2 font-mono text-muted-foreground">{m.ceiling || "—"}</div>
                    <div className="col-span-2">
                      {m.confidence && (
                        <span className={`text-[10px] uppercase tracking-wide px-1.5 py-0.5 rounded ${confidenceBadgeClass(m.confidence)}`}>
                          {m.confidence}
                        </span>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {Array.isArray(sheet.extras) && sheet.extras.length > 0 && (
          <div className="rounded-md border border-border overflow-hidden">
            <div className="grid grid-cols-12 gap-3 px-4 py-2 text-[10px] uppercase tracking-wider text-muted-foreground bg-muted/40 font-semibold">
              <div className="col-span-3">Additional</div>
              <div className="col-span-3">Value</div>
              <div className="col-span-2">Confidence</div>
              <div className="col-span-4">Source</div>
            </div>
            {sheet.extras.map((extra, i) => (
              <ModelSheetRow key={`${extra.label}-${i}`} label={extra.label} datum={extra.value} />
            ))}
          </div>
        )}
      </CardContent>
    </Card>
  );
}

function AnalysisDetailModal({ evalId, analysisId, onClose }: { evalId: number, analysisId: number | null, onClose: () => void }) {
  const { data: analysis, isLoading } = useGetNeuroModelAnalysis(evalId, analysisId || 0, {
    query: {
      enabled: !!analysisId,
      refetchInterval: (query: any) => {
        const status = query?.state?.data?.status;
        return (status === "complete" || status === "error") ? false : 3000;
      }
    } as any
  });

  if (!analysisId) return null;

  return (
    <Dialog open={!!analysisId} onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-w-4xl max-h-[80vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Code Analysis Detail</DialogTitle>
        </DialogHeader>
        {isLoading ? (
          <div className="flex justify-center p-12"><Loader2 className="w-8 h-8 animate-spin text-primary" /></div>
        ) : analysis ? (
          <div className="space-y-6">
            <div className="flex items-center justify-between">
              <h3 className="text-xl font-bold">{analysis.title}</h3>
              <span className={`text-xs px-2 py-1 rounded-sm uppercase tracking-wider font-semibold ${
                analysis.status === 'complete' ? 'bg-green-500/20 text-green-400' :
                analysis.status === 'error' ? 'bg-destructive/20 text-destructive-foreground' :
                'bg-primary/20 text-primary animate-pulse'
              }`}>
                {analysis.status}
              </span>
            </div>
            
            {analysis.status === 'complete' && (
              <>
                <div className="flex items-center justify-between p-4 rounded-md bg-muted/50 border border-border">
                  <span className="font-medium">Overall Traceability Score</span>
                  <span className={`text-2xl font-bold ${getColorForScore(analysis.overallTraceability)}`}>
                    {analysis.overallTraceability != null ? analysis.overallTraceability : "--"}
                  </span>
                </div>
                
                {analysis.summary && (
                  <div className="space-y-2">
                    <h4 className="font-semibold border-b border-border pb-1">Summary</h4>
                    <p className="text-sm text-muted-foreground whitespace-pre-wrap">{analysis.summary}</p>
                  </div>
                )}

                {analysis.segments && (
                  <div className="space-y-2">
                    <h4 className="font-semibold border-b border-border pb-1">Segments</h4>
                    <pre className="text-xs bg-muted/30 p-4 rounded-md overflow-x-auto whitespace-pre-wrap border border-border/50">
                      {(() => {
                        try { return JSON.stringify(JSON.parse(analysis.segments), null, 2); }
                        catch { return analysis.segments; }
                      })()}
                    </pre>
                  </div>
                )}

                {analysis.traceabilityMatrix && (
                  <div className="space-y-2">
                    <h4 className="font-semibold border-b border-border pb-1">Traceability Matrix</h4>
                    <pre className="text-xs bg-muted/30 p-4 rounded-md overflow-x-auto whitespace-pre-wrap border border-border/50">
                      {(() => {
                        try { return JSON.stringify(JSON.parse(analysis.traceabilityMatrix), null, 2); }
                        catch { return analysis.traceabilityMatrix; }
                      })()}
                    </pre>
                  </div>
                )}
              </>
            )}
            
            {analysis.status === 'error' && (
              <div className="p-4 bg-destructive/10 border border-destructive/20 rounded-md">
                <p className="text-destructive text-sm font-medium">{analysis.summary || "Analysis failed."}</p>
              </div>
            )}
          </div>
        ) : (
          <div className="text-center p-8 text-muted-foreground">Analysis not found.</div>
        )}
      </DialogContent>
    </Dialog>
  );
}

export default function EvaluationDetail() {
  const { id } = useParams();
  const numericId = parseInt(id || "0", 10);
  const [, setLocation] = useLocation();
  const { toast } = useToast();
  const queryClient = useQueryClient();

  const [codeSnippet, setCodeSnippet] = useState("");
  const [codeTitle, setCodeTitle] = useState("");
  const [selectedAnalysisId, setSelectedAnalysisId] = useState<number | null>(null);

  const { data: evaluation, isLoading } = useGetNeuroEvaluation(numericId, {
    query: {
      enabled: !!numericId,
      refetchInterval: (query: any) => {
        const status = query?.state?.data?.status;
        return (status === "complete" || status === "error") ? false : 3000;
      }
    } as any
  });

  const { data: analyses, isLoading: isLoadingAnalyses } = useListNeuroModelAnalyses(numericId, {
    query: {
      enabled: !!numericId,
      refetchInterval: (query: any) => {
        const list = query?.state?.data;
        if (!Array.isArray(list) || list.length === 0) return false;
        const allDone = list.every((a: any) => a.status === "complete" || a.status === "error");
        return allDone ? false : 3000;
      }
    } as any
  });

  const deleteEval = useDeleteNeuroEvaluation();
  const rerunEval = useRerunNeuroEvaluation();
  const createAnalysis = useCreateNeuroModelAnalysis();

  const handleDelete = () => {
    if (confirm("Are you sure you want to delete this evaluation?")) {
      deleteEval.mutate({ id: numericId }, {
        onSuccess: () => {
          toast({ title: "Evaluation deleted" });
          setLocation("/evaluations");
        }
      });
    }
  };

  const handleRerun = () => {
    rerunEval.mutate({ id: numericId }, {
      onSuccess: () => {
        toast({ title: "Rerun started" });
        queryClient.invalidateQueries({ queryKey: getGetNeuroEvaluationQueryKey(numericId) });
      }
    });
  };

  const handleAnalyzeCode = (e: React.FormEvent) => {
    e.preventDefault();
    if (!codeSnippet) return;

    createAnalysis.mutate({
      id: numericId,
      data: {
        title: codeTitle || "Untitled Segment",
        codeSnippet,
        language: "python"
      }
    }, {
      onSuccess: () => {
        toast({ title: "Analysis started" });
        setCodeSnippet("");
        setCodeTitle("");
        queryClient.invalidateQueries({ queryKey: getListNeuroModelAnalysesQueryKey(numericId) });
      }
    });
  };

  if (isLoading) {
    return (
      <div className="flex items-center justify-center h-[50vh]">
        <Loader2 className="w-8 h-8 animate-spin text-primary" />
      </div>
    );
  }

  if (!evaluation) {
    return (
      <div className="text-center p-12 border border-dashed rounded-lg border-border text-muted-foreground">
        Evaluation not found.
      </div>
    );
  }

  const dimensions = [
    { key: "dataStimulusScore", label: "Data & Stimulus Disclosure", weight: "15%" },
    { key: "modelResolvabilityScore", label: "Dataset / Model Resolvability", weight: "12%" },
    { key: "simulatorCodeScore", label: "Simulator & Code Availability", weight: "12%" },
    { key: "modelTraceabilityScore", label: "Model-to-Code Traceability", weight: "15%" },
    { key: "modelSpecScore", label: "Neural Model Spec Clarity", weight: "14%" },
    { key: "reproPackageScore", label: "Reproducibility Package Quality", weight: "7%" },
    { key: "neuralCodingScore", label: "Neural-Coding / Information-Theoretic Rigor", weight: "25%" },
  ];

  let accessions: any[] = [];
  try {
    if (evaluation.accessions) {
      accessions = JSON.parse(evaluation.accessions);
      if (!Array.isArray(accessions)) accessions = [];
    }
  } catch (e) {
    console.error("Failed to parse accessions", e);
  }

  let evidenceItems: any[] = [];
  try {
    if (evaluation.evidenceItems) {
      evidenceItems = JSON.parse(evaluation.evidenceItems);
      if (!Array.isArray(evidenceItems)) evidenceItems = [];
    }
  } catch (e) {
    console.error("Failed to parse evidenceItems", e);
  }

  let modelSheet: ModelSheet | null = null;
  try {
    if (evaluation.modelSheet) {
      const parsed = typeof evaluation.modelSheet === "string"
        ? JSON.parse(evaluation.modelSheet)
        : evaluation.modelSheet;
      if (parsed && typeof parsed === "object") modelSheet = parsed as ModelSheet;
    }
  } catch (e) {
    console.error("Failed to parse modelSheet", e);
  }
  const hasModelSheet = !!modelSheet && Object.values(modelSheet).some(
    (v) => v != null && (!Array.isArray(v) || v.length > 0)
  );

  let recordingMetrics: RecordingMetricsSheet | null = null;
  try {
    if (evaluation.recordingMetrics) {
      const parsed = typeof evaluation.recordingMetrics === "string"
        ? JSON.parse(evaluation.recordingMetrics)
        : evaluation.recordingMetrics;
      if (parsed && typeof parsed === "object") recordingMetrics = parsed as RecordingMetricsSheet;
    }
  } catch (e) {
    console.error("Failed to parse recordingMetrics", e);
  }
  const hasRecordingMetrics = !!recordingMetrics && Object.values(recordingMetrics).some(
    (v) => v != null && (!Array.isArray(v) || v.length > 0)
  );

  let sourceData: SourceDataSheet | null = null;
  try {
    if (evaluation.sourceData) {
      const parsed = typeof evaluation.sourceData === "string"
        ? JSON.parse(evaluation.sourceData)
        : evaluation.sourceData;
      if (parsed && typeof parsed === "object") sourceData = parsed as SourceDataSheet;
    }
  } catch (e) {
    console.error("Failed to parse sourceData", e);
  }
  const hasSourceData = !!sourceData && Object.values(sourceData).some(
    (v) => v != null && (!Array.isArray(v) || v.length > 0)
  );

  return (
    <div className="max-w-6xl mx-auto space-y-8 animate-in fade-in zoom-in duration-500 pb-12">
      <div className="flex items-start justify-between">
        <div className="space-y-1">
          <div className="flex items-center gap-3">
            <h1 className="text-3xl font-bold tracking-tight">{evaluation.title || evaluation.pdfFilename || "Untitled"}</h1>
            <span className={`text-xs px-2 py-1 rounded-sm uppercase tracking-wider font-semibold ${
              evaluation.status === 'complete' ? 'bg-green-500/20 text-green-400' :
              evaluation.status === 'error' ? 'bg-destructive/20 text-destructive-foreground' :
              'bg-primary/20 text-primary animate-pulse'
            }`}>
              {evaluation.status}
            </span>
          </div>
          {evaluation.paperUrl && (
            <a href={evaluation.paperUrl} target="_blank" rel="noreferrer" className="text-muted-foreground hover:text-primary hover:underline text-sm break-all">
              {evaluation.paperUrl}
            </a>
          )}
        </div>
        <div className="flex items-center gap-2">
          <Button variant="outline" size="sm" onClick={handleRerun} disabled={rerunEval.isPending}>
            {rerunEval.isPending ? <Loader2 className="w-4 h-4 mr-2 animate-spin" /> : <RotateCw className="w-4 h-4 mr-2" />}
            Rerun
          </Button>
          <Button variant="destructive" size="sm" onClick={handleDelete} disabled={deleteEval.isPending}>
            {deleteEval.isPending ? <Loader2 className="w-4 h-4 mr-2 animate-spin" /> : <Trash2 className="w-4 h-4 mr-2" />}
            Delete
          </Button>
        </div>
      </div>

      {evaluation.status === "error" && (
        <Card className="bg-destructive/10 border-destructive/20">
          <CardContent className="p-6">
            <div className="flex items-start gap-3">
              <AlertCircle className="w-6 h-6 text-destructive shrink-0" />
              <div>
                <h3 className="font-semibold text-destructive">Evaluation Failed</h3>
                <p className="text-destructive-foreground mt-1 whitespace-pre-wrap">{evaluation.summary || "An unknown error occurred during analysis."}</p>
              </div>
            </div>
          </CardContent>
        </Card>
      )}

      {evaluation.status === "complete" && (
        <>
          <div className="grid lg:grid-cols-3 gap-6">
            <Card className="lg:col-span-1 bg-card/50 backdrop-blur-sm flex flex-col justify-center items-center py-10 border-primary/20 relative overflow-hidden">
              <div className="absolute inset-0 bg-primary/5 pattern-dots pointer-events-none"></div>
              <div className="text-center relative z-10">
                <div className="text-sm font-medium text-muted-foreground uppercase tracking-widest mb-2">Overall Score</div>
                <div className={`text-8xl font-black tracking-tighter ${getColorForScore(evaluation.overallScore)}`}>
                  {evaluation.overallScore}
                </div>
              </div>
            </Card>
            <Card className="lg:col-span-2 bg-card/50 backdrop-blur-sm">
              <CardHeader>
                <CardTitle>Dimension Breakdown</CardTitle>
              </CardHeader>
              <CardContent className="space-y-4">
                {dimensions.map(dim => {
                  const score = evaluation[dim.key as keyof typeof evaluation] as number | null;
                  return (
                    <div key={dim.key} className="space-y-1">
                      <div className="flex justify-between text-sm">
                        <span className="font-medium">{dim.label} <span className="text-muted-foreground">({dim.weight})</span></span>
                        <span className={`font-bold ${getColorForScore(score)}`}>{score != null ? score : "--"}</span>
                      </div>
                      <div className="h-2 rounded-full bg-muted overflow-hidden">
                        {score != null && (
                          <div 
                            className={`h-full ${getBgColorForScore(score).replace('/20', '')}`} 
                            style={{ width: `${score}%` }}
                          />
                        )}
                      </div>
                    </div>
                  );
                })}
              </CardContent>
            </Card>
          </div>

          <div className="grid md:grid-cols-2 gap-6">
            <div className="space-y-6">
              <Card className="bg-card/50 backdrop-blur-sm">
                <CardHeader>
                  <CardTitle>Summary</CardTitle>
                </CardHeader>
                <CardContent>
                  <p className="text-sm text-muted-foreground leading-relaxed whitespace-pre-wrap">
                    {evaluation.summary || "No summary provided."}
                  </p>
                </CardContent>
              </Card>

              <Card className="bg-card/50 backdrop-blur-sm">
                <CardHeader>
                  <CardTitle>Key Findings</CardTitle>
                </CardHeader>
                <CardContent>
                  <p className="text-sm text-muted-foreground leading-relaxed whitespace-pre-wrap">
                    {evaluation.findings || "No findings provided."}
                  </p>
                </CardContent>
              </Card>
              
              <Card className="bg-card/50 backdrop-blur-sm">
                <CardHeader>
                  <CardTitle>Gaps & Recommendations</CardTitle>
                </CardHeader>
                <CardContent className="space-y-4">
                  <div>
                    <h4 className="font-semibold text-foreground mb-1 text-sm uppercase tracking-wider">Gaps</h4>
                    <p className="text-sm text-muted-foreground leading-relaxed whitespace-pre-wrap">
                      {evaluation.gaps || "None."}
                    </p>
                  </div>
                  <div>
                    <h4 className="font-semibold text-foreground mb-1 text-sm uppercase tracking-wider">Recommendations</h4>
                    <p className="text-sm text-muted-foreground leading-relaxed whitespace-pre-wrap">
                      {evaluation.recommendations || "None."}
                    </p>
                  </div>
                </CardContent>
              </Card>
            </div>

            <div className="space-y-6">
              <Card className="bg-card/50 backdrop-blur-sm">
                <CardHeader>
                  <CardTitle className="flex items-center gap-2">
                    <Database className="w-5 h-5 text-primary" />
                    Resolved Accessions
                  </CardTitle>
                </CardHeader>
                <CardContent>
                  {accessions.length > 0 ? (
                    <div className="space-y-3">
                      {accessions.map((acc, i) => {
                        const accUrl = acc.apiUrl || acc.url;
                        return (
                        <div key={i} className="text-sm border border-border p-3 rounded-md bg-muted/20">
                          <div className="flex items-center justify-between gap-2 mb-1">
                            <div className="font-semibold break-all">{acc.identifier || acc.id || acc.accession || acc.name || "Unknown Accession"}</div>
                            {acc.resolved ? (
                              <span className="shrink-0 text-[10px] uppercase tracking-wide px-1.5 py-0.5 rounded bg-emerald-500/15 text-emerald-400">Resolved</span>
                            ) : (
                              <span className="shrink-0 text-[10px] uppercase tracking-wide px-1.5 py-0.5 rounded bg-amber-500/15 text-amber-400">Unverified</span>
                            )}
                          </div>
                          {(acc.repository || acc.type) && (
                            <div className="text-xs text-muted-foreground">{acc.repository}{acc.type ? ` · ${acc.type}` : ""}</div>
                          )}
                          {(acc.title || acc.description) && (
                            <div className="text-muted-foreground mt-1">{acc.title || acc.description}</div>
                          )}
                          {accUrl && (
                            <a href={accUrl} target="_blank" rel="noreferrer" className="text-primary hover:underline text-xs mt-2 inline-block break-all">
                              {accUrl}
                            </a>
                          )}
                        </div>
                        );
                      })}
                    </div>
                  ) : (
                    <div className="text-sm text-muted-foreground">No accessions resolved.</div>
                  )}
                </CardContent>
              </Card>

              <Card className="bg-card/50 backdrop-blur-sm">
                <CardHeader>
                  <CardTitle>Evidence Items</CardTitle>
                </CardHeader>
                <CardContent>
                  {evidenceItems.length > 0 ? (
                    <div className="space-y-4">
                      {evidenceItems.map((item, i) => {
                        const evType = item.evidenceType;
                        const tone =
                          evType === "positive" ? "positive" :
                          (evType === "negative" || evType === "missing") ? "negative" :
                          evType === "partial" ? "partial" : "neutral";
                        const badgeClass =
                          tone === "positive" ? "bg-emerald-500/15 text-emerald-400" :
                          tone === "negative" ? "bg-red-500/15 text-red-400" :
                          tone === "partial" ? "bg-amber-500/15 text-amber-400" :
                          "bg-muted text-muted-foreground";
                        const borderClass =
                          tone === "positive" ? "border-emerald-500/50" :
                          tone === "negative" ? "border-red-500/50" :
                          tone === "partial" ? "border-amber-500/50" :
                          "border-primary/50";
                        return (
                        <div key={i} className="text-sm space-y-1">
                          <div className="flex items-center gap-2">
                            <span className={`text-[10px] uppercase tracking-wide px-1.5 py-0.5 rounded ${badgeClass}`}>
                              {evType || "evidence"}
                            </span>
                            {item.section && <span className="text-xs text-muted-foreground">{item.section}</span>}
                            {item.confidence && <span className="text-[10px] text-muted-foreground ml-auto">{item.confidence} confidence</span>}
                          </div>
                          {(item.claim || item.dimension) && (
                            <div className="font-medium text-foreground">{item.claim || item.dimension}</div>
                          )}
                          <p className={`text-muted-foreground italic border-l-2 pl-3 py-1 ${borderClass}`}>
                            "{item.span || item.quote || item.text}"
                          </p>
                          {item.identifier && (
                            <div className="text-xs text-primary/80 break-all">{item.identifier}</div>
                          )}
                        </div>
                        );
                      })}
                    </div>
                  ) : (
                    <div className="text-sm text-muted-foreground">No evidence items found.</div>
                  )}
                </CardContent>
              </Card>
            </div>
          </div>

          {hasSourceData && sourceData && <SourceDataSheetCard sheet={sourceData} />}

          {hasModelSheet && modelSheet && <ModelSheetCard sheet={modelSheet} />}

          {hasRecordingMetrics && recordingMetrics && <RecordingMetricsCard sheet={recordingMetrics} />}

          <div className="space-y-4 pt-8">
            <h3 className="text-2xl font-bold tracking-tight border-b border-border pb-2 flex items-center gap-2">
              <FileCode className="w-6 h-6 text-primary" />
              Code Traceability Analysis
            </h3>
            
            <div className="grid md:grid-cols-2 gap-6">
              <Card className="bg-card/50 backdrop-blur-sm border-primary/20">
                <CardHeader>
                  <CardTitle>Submit Simulation Code</CardTitle>
                  <CardDescription>Submit snippet of simulation code for traceability mapping back to the paper.</CardDescription>
                </CardHeader>
                <CardContent>
                  <form onSubmit={handleAnalyzeCode} className="space-y-4">
                    <div className="space-y-2">
                      <Label htmlFor="title">Snippet Title</Label>
                      <Input id="title" placeholder="e.g. LIF Neuron Setup" value={codeTitle} onChange={e => setCodeTitle(e.target.value)} className="bg-background/50" />
                    </div>
                    <div className="space-y-2">
                      <Label htmlFor="code">Model / Simulation Code</Label>
                      <Textarea 
                        id="code" 
                        placeholder="Paste Python/NEURON/NEST code here..." 
                        className="font-mono text-sm min-h-[150px] bg-background/50"
                        value={codeSnippet}
                        onChange={e => setCodeSnippet(e.target.value)}
                      />
                    </div>
                    <Button type="submit" disabled={!codeSnippet || createAnalysis.isPending} className="w-full">
                      {createAnalysis.isPending ? <Loader2 className="w-4 h-4 mr-2 animate-spin" /> : <FileCode className="w-4 h-4 mr-2" />}
                      Analyze Code Traceability
                    </Button>
                  </form>
                </CardContent>
              </Card>

              <div className="space-y-4">
                <h4 className="font-semibold text-lg">Analyzed Snippets</h4>
                {isLoadingAnalyses ? (
                  <div className="flex justify-center p-8"><Loader2 className="w-6 h-6 animate-spin text-primary" /></div>
                ) : analyses && analyses.length > 0 ? (
                  <div className="grid gap-3">
                    {analyses.map(analysis => (
                      <Card 
                        key={analysis.id} 
                        className="bg-card hover:bg-muted/50 transition-colors cursor-pointer"
                        onClick={() => setSelectedAnalysisId(analysis.id)}
                      >
                        <CardContent className="p-4">
                          <div className="flex items-center justify-between mb-2">
                            <div className="font-semibold flex items-center gap-2">
                              <FileCode className="w-4 h-4 text-primary" />
                              {analysis.title}
                            </div>
                            <span className={`text-[10px] px-2 py-0.5 rounded-sm uppercase tracking-wider font-semibold ${
                              analysis.status === 'complete' ? 'bg-green-500/20 text-green-400' :
                              analysis.status === 'error' ? 'bg-destructive/20 text-destructive-foreground' :
                              'bg-primary/20 text-primary animate-pulse'
                            }`}>
                              {analysis.status}
                            </span>
                          </div>
                          {analysis.status === 'complete' && (
                            <div className="flex items-center gap-2 text-sm text-muted-foreground">
                              Traceability Score: 
                              <span className={`font-bold ${getColorForScore(analysis.overallTraceability)}`}>
                                {analysis.overallTraceability != null ? analysis.overallTraceability : "--"}
                              </span>
                            </div>
                          )}
                        </CardContent>
                      </Card>
                    ))}
                  </div>
                ) : (
                  <div className="text-center p-8 border border-dashed rounded-lg border-border text-muted-foreground text-sm">
                    No code snippets analyzed yet. Submit one to the left.
                  </div>
                )}
              </div>
            </div>
          </div>
        </>
      )}

      <OutreachSection evalId={numericId} />

      <AnalysisDetailModal 
        evalId={numericId} 
        analysisId={selectedAnalysisId} 
        onClose={() => setSelectedAnalysisId(null)} 
      />
    </div>
  );
}
