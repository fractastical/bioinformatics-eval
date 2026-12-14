import { useState } from "react";
import { Link, useRoute, useSearch } from "wouter";
import {
  useGetPaper,
  useValidatePaper,
  usePublishPaper,
  useReviewPaper,
} from "@workspace/api-client-react";
import type { GetPaperParams } from "@workspace/api-client-react";
import type {
  OpusVerdict,
  PublishResult,
  MeritReview,
  MeritCheck,
} from "@workspace/api-client-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { useToast } from "@/hooks/use-toast";
import {
  ArrowLeft,
  CheckCircle2,
  PencilLine,
  AlertCircle,
  ShieldCheck,
  ExternalLink,
  Loader2,
  Sparkles,
  Rocket,
  ClipboardCheck,
  XCircle,
  MinusCircle,
  HelpCircle,
  Globe,
  FlaskConical,
} from "lucide-react";
import type { LucideIcon } from "lucide-react";

const SEVERITY_STYLES: Record<string, string> = {
  high: "bg-red-500/15 text-red-600 dark:text-red-400 border-red-500/30",
  medium: "bg-amber-500/15 text-amber-600 dark:text-amber-400 border-amber-500/30",
  low: "bg-blue-500/15 text-blue-600 dark:text-blue-400 border-blue-500/30",
};

function VerdictPanel({ verdict }: { verdict: OpusVerdict }) {
  const highs = verdict.issues.filter((i) => i.severity === "high").length;
  return (
    <div className="rounded-lg border border-border bg-muted/30 p-4 space-y-3">
      <div className="flex items-center gap-2">
        <ShieldCheck className="w-4 h-4 text-primary" />
        <span className="font-medium text-sm">
          Opus verdict:{" "}
          <span
            className={
              verdict.verdict === "pass" ? "text-green-600 dark:text-green-400" : "text-amber-600 dark:text-amber-400"
            }
          >
            {verdict.verdict}
          </span>
        </span>
        {highs > 0 && (
          <Badge className={SEVERITY_STYLES.high}>{highs} high-severity</Badge>
        )}
      </div>
      <p className="text-sm text-muted-foreground">{verdict.summary}</p>
      {verdict.issues.length > 0 && (
        <ul className="space-y-2">
          {verdict.issues.map((issue, idx) => (
            <li key={idx} className="text-sm flex items-start gap-2">
              <Badge className={`${SEVERITY_STYLES[issue.severity]} flex-shrink-0`}>
                {issue.severity}
              </Badge>
              <span>
                <span className="font-mono text-xs text-muted-foreground">{issue.field}</span>{" "}
                — {issue.problem}{" "}
                <span className="text-muted-foreground italic">Fix: {issue.suggestedFix}</span>
              </span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

const MERIT_STATUS_CONFIG: Record<
  MeritCheck["status"],
  { icon: LucideIcon; className: string; label: string }
> = {
  yes: {
    icon: CheckCircle2,
    className: "text-green-600 dark:text-green-400",
    label: "Yes",
  },
  partial: {
    icon: MinusCircle,
    className: "text-amber-600 dark:text-amber-400",
    label: "Partial",
  },
  no: {
    icon: XCircle,
    className: "text-red-600 dark:text-red-400",
    label: "No",
  },
  unclear: {
    icon: HelpCircle,
    className: "text-muted-foreground",
    label: "Unclear",
  },
};

function MeritPanel({ review }: { review: MeritReview }) {
  return (
    <div className="rounded-lg border border-border bg-muted/30 p-4 space-y-3">
      <div className="flex items-center gap-2">
        <ClipboardCheck className="w-4 h-4 text-primary" />
        <span className="font-medium text-sm">Scientific-merit review</span>
      </div>
      <p className="text-sm text-muted-foreground">{review.summary}</p>
      <ul className="space-y-3">
        {review.checks.map((check) => {
          const cfg = MERIT_STATUS_CONFIG[check.status];
          const Icon = cfg.icon;
          return (
            <li key={check.key} className="flex items-start gap-3">
              <Icon className={`w-5 h-5 flex-shrink-0 mt-0.5 ${cfg.className}`} />
              <div className="space-y-0.5">
                <div className="text-sm font-medium flex items-center gap-2">
                  {check.label}
                  <span className={`text-xs font-semibold ${cfg.className}`}>
                    {cfg.label}
                  </span>
                </div>
                <p className="text-sm text-muted-foreground">{check.rationale}</p>
              </div>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

export default function PaperDetail() {
  const [, params] = useRoute("/papers/:id");
  const id = Number(params?.id);
  const search = useSearch();
  const rawEnv = new URLSearchParams(search).get("env");
  // Strict env parsing: absent => production, but a present-but-invalid value is
  // an error (never silently coerced to production — that could mis-target the
  // wrong Zenodo world under id collisions, including on the irreversible publish).
  const envInvalid =
    rawEnv !== null && rawEnv !== "sandbox" && rawEnv !== "production";
  const env: GetPaperParams["env"] =
    rawEnv === "sandbox" ? "sandbox" : "production";
  const queryParams: GetPaperParams = { env };
  const { toast } = useToast();

  const {
    data: paper,
    isLoading,
    isError,
  } = useGetPaper(id, queryParams, {
    // Orval's generated UseQueryOptions insists on queryKey; cast to pass `enabled`.
    query: { enabled: !envInvalid } as never,
  });
  const [verdict, setVerdict] = useState<OpusVerdict | null>(null);
  const [review, setReview] = useState<MeritReview | null>(null);
  const [confirmOpen, setConfirmOpen] = useState(false);

  const reviewMerit = useReviewPaper({
    mutation: {
      onSuccess: (r) => {
        setReview(r);
        toast({
          title: "Merit review complete",
          description: r.summary,
        });
      },
      onError: () =>
        toast({
          variant: "destructive",
          title: "Review failed",
          description: "Could not run the merit review (the paper may have no readable text).",
        }),
    },
  });

  const validate = useValidatePaper({
    mutation: {
      onSuccess: (v) => {
        setVerdict(v);
        toast({
          title: "Validation complete",
          description: `Opus verdict: ${v.verdict}`,
        });
      },
      onError: () =>
        toast({
          variant: "destructive",
          title: "Validation failed",
          description: "Could not run the Opus gate.",
        }),
    },
  });

  const publish = usePublishPaper({
    mutation: {
      onSuccess: (res: PublishResult) => {
        setVerdict(res.verdict);
        if (res.published) {
          toast({
            title: "Published",
            description: res.doi ? `DOI: ${res.doi}` : "The record is now public.",
          });
        }
      },
      onError: (err) => {
        const data = (err as { data?: PublishResult | null } | undefined)?.data;
        const blocked = data?.verdict;
        if (blocked) setVerdict(blocked);
        toast({
          variant: "destructive",
          title: "Publish blocked",
          description: blocked
            ? "The Opus gate blocked this publish. See the verdict below."
            : "Could not publish this paper.",
        });
      },
    },
  });

  if (envInvalid) {
    return (
      <div className="max-w-4xl mx-auto px-6 py-10">
        <Link href="/papers" className="text-sm text-muted-foreground hover:text-foreground inline-flex items-center gap-1">
          <ArrowLeft className="w-4 h-4" /> Back to Papers
        </Link>
        <Card className="mt-6">
          <CardContent className="py-8 text-center text-sm text-muted-foreground">
            Invalid environment <span className="font-mono">"{rawEnv}"</span>. The
            env must be <span className="font-mono">production</span> or{" "}
            <span className="font-mono">sandbox</span>.
          </CardContent>
        </Card>
      </div>
    );
  }

  if (isLoading) {
    return (
      <div className="max-w-4xl mx-auto px-6 py-10 space-y-4">
        <Skeleton className="h-8 w-2/3" />
        <Skeleton className="h-64 w-full" />
      </div>
    );
  }

  if (isError || !paper) {
    return (
      <div className="max-w-4xl mx-auto px-6 py-10">
        <Link href="/papers" className="text-sm text-muted-foreground hover:text-foreground inline-flex items-center gap-1">
          <ArrowLeft className="w-4 h-4" /> Back to Papers
        </Link>
        <Card className="mt-6">
          <CardContent className="py-8 text-center text-sm text-muted-foreground">
            Paper not found.
          </CardContent>
        </Card>
      </div>
    );
  }

  const isPublished = paper.submitted || paper.state === "done";
  const pdfFile = paper.files.find((f) => f.filename.toLowerCase().endsWith(".pdf"));
  const pdfUrl = pdfFile
    ? `${import.meta.env.BASE_URL}api/papers/${paper.id}/files/${encodeURIComponent(pdfFile.filename)}?env=${env}`
    : null;

  return (
    <div className="max-w-4xl mx-auto px-6 py-10">
      <Link href="/papers" className="text-sm text-muted-foreground hover:text-foreground inline-flex items-center gap-1">
        <ArrowLeft className="w-4 h-4" /> Back to Papers
      </Link>

      <div className="mt-4 flex items-start justify-between gap-4">
        <h1 className="text-2xl font-semibold tracking-tight leading-snug">{paper.title}</h1>
        <div className="flex items-center gap-1.5 flex-shrink-0">
          <Badge
            className={
              paper.environment === "sandbox"
                ? "bg-purple-500/15 text-purple-600 dark:text-purple-400 border-purple-500/30 gap-1"
                : "bg-blue-500/15 text-blue-600 dark:text-blue-400 border-blue-500/30 gap-1"
            }
          >
            {paper.environment === "sandbox" ? (
              <FlaskConical className="w-3.5 h-3.5" />
            ) : (
              <Globe className="w-3.5 h-3.5" />
            )}
            {paper.environment === "sandbox" ? "Sandbox" : "Production"}
          </Badge>
          {isPublished ? (
            <Badge className="bg-green-500/15 text-green-600 dark:text-green-400 border-green-500/30 gap-1">
              <CheckCircle2 className="w-3.5 h-3.5" /> Published
            </Badge>
          ) : paper.state === "error" ? (
            <Badge className="bg-red-500/15 text-red-600 dark:text-red-400 border-red-500/30 gap-1">
              <AlertCircle className="w-3.5 h-3.5" /> Error
            </Badge>
          ) : (
            <Badge className="bg-amber-500/15 text-amber-600 dark:text-amber-400 border-amber-500/30 gap-1">
              <PencilLine className="w-3.5 h-3.5" /> Draft
            </Badge>
          )}
        </div>
      </div>

      <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-muted-foreground">
        {paper.creators && paper.creators.length > 0 && (
          <span>{paper.creators.map((c) => c.name).join(", ")}</span>
        )}
        {paper.publicationDate && <span>· {paper.publicationDate}</span>}
        {paper.license && <span>· {paper.license}</span>}
      </div>

      {(paper.doi || paper.recordUrl || paper.htmlUrl) && (
        <div className="mt-3 flex flex-wrap gap-3 text-sm">
          {paper.doi && (
            <a
              href={`https://doi.org/${paper.doi}`}
              target="_blank"
              rel="noreferrer"
              className="text-primary hover:underline inline-flex items-center gap-1 font-mono"
            >
              {paper.doi} <ExternalLink className="w-3.5 h-3.5" />
            </a>
          )}
          {(paper.recordUrl || paper.htmlUrl) && (
            <a
              href={(paper.recordUrl || paper.htmlUrl)!}
              target="_blank"
              rel="noreferrer"
              className="text-primary hover:underline inline-flex items-center gap-1"
            >
              View on Zenodo <ExternalLink className="w-3.5 h-3.5" />
            </a>
          )}
        </div>
      )}

      {/* Metadata */}
      {paper.description && (
        <Card className="mt-6">
          <CardHeader>
            <CardTitle className="text-base">Abstract</CardTitle>
          </CardHeader>
          <CardContent>
            <div
              className="prose prose-sm dark:prose-invert max-w-none text-muted-foreground"
              dangerouslySetInnerHTML={{ __html: paper.description }}
            />
          </CardContent>
        </Card>
      )}

      {paper.keywords && paper.keywords.length > 0 && (
        <div className="mt-4 flex flex-wrap gap-2">
          {paper.keywords.map((k) => (
            <Badge key={k} variant="secondary">
              {k}
            </Badge>
          ))}
        </div>
      )}

      {/* Publish controls (drafts only) */}
      {!isPublished && (
        <Card className="mt-6 border-primary/30">
          <CardHeader>
            <CardTitle className="text-base flex items-center gap-2">
              <Rocket className="w-4 h-4 text-primary" /> Publish to Zenodo
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            <p className="text-sm text-muted-foreground">
              Publishing mints a permanent DOI and is <strong>irreversible</strong>. A Claude Opus
              review gate must pass first (verdict <em>pass</em> with zero high-severity issues).
            </p>
            <div className="flex flex-wrap gap-3">
              <Button
                variant="outline"
                onClick={() => validate.mutate({ id: paper.id, params: queryParams })}
                disabled={validate.isPending}
              >
                {validate.isPending ? (
                  <Loader2 className="w-4 h-4 mr-2 animate-spin" />
                ) : (
                  <Sparkles className="w-4 h-4 mr-2" />
                )}
                Run Opus validation
              </Button>
              <Button
                onClick={() => setConfirmOpen(true)}
                disabled={publish.isPending}
              >
                {publish.isPending ? (
                  <Loader2 className="w-4 h-4 mr-2 animate-spin" />
                ) : (
                  <Rocket className="w-4 h-4 mr-2" />
                )}
                Publish…
              </Button>
            </div>
            {verdict && <VerdictPanel verdict={verdict} />}
          </CardContent>
        </Card>
      )}

      {isPublished && verdict && (
        <div className="mt-6">
          <VerdictPanel verdict={verdict} />
        </div>
      )}

      {/* Scientific-merit review (read-only; available for any paper) */}
      <Card className="mt-6">
        <CardHeader>
          <CardTitle className="text-base flex items-center gap-2">
            <ClipboardCheck className="w-4 h-4 text-primary" /> Scientific merit
          </CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          <p className="text-sm text-muted-foreground">
            An internal Claude Opus review of the paper's substance — whether it presents new
            data, includes meaningful code, and contributes something new to the field. This is
            informational only and does not affect publishing.
          </p>
          <Button
            variant="outline"
            onClick={() => reviewMerit.mutate({ id: paper.id, params: queryParams })}
            disabled={reviewMerit.isPending}
          >
            {reviewMerit.isPending ? (
              <Loader2 className="w-4 h-4 mr-2 animate-spin" />
            ) : (
              <ClipboardCheck className="w-4 h-4 mr-2" />
            )}
            {review ? "Re-run merit review" : "Run merit review"}
          </Button>
          {review && <MeritPanel review={review} />}
        </CardContent>
      </Card>

      {/* PDF preview */}
      {pdfUrl && (
        <Card className="mt-6">
          <CardHeader className="flex flex-row items-center justify-between">
            <CardTitle className="text-base">{pdfFile?.filename}</CardTitle>
            <a
              href={pdfUrl}
              target="_blank"
              rel="noreferrer"
              className="text-sm text-primary hover:underline inline-flex items-center gap-1"
            >
              Open <ExternalLink className="w-3.5 h-3.5" />
            </a>
          </CardHeader>
          <CardContent>
            <iframe
              src={pdfUrl}
              title={pdfFile?.filename}
              className="w-full h-[700px] rounded border border-border bg-white"
            />
          </CardContent>
        </Card>
      )}

      <AlertDialog open={confirmOpen} onOpenChange={setConfirmOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Publish this paper to Zenodo?</AlertDialogTitle>
            <AlertDialogDescription>
              This mints a permanent DOI and <strong>cannot be undone</strong>. The Claude Opus gate
              will run first and will block the publish if it finds high-severity issues.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => {
                setConfirmOpen(false);
                publish.mutate({
                  id: paper.id,
                  params: queryParams,
                  data: { confirm: true },
                });
              }}
            >
              Publish permanently
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
