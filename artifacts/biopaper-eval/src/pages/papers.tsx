import { Link } from "wouter";
import { useListPapers } from "@workspace/api-client-react";
import type { Paper } from "@workspace/api-client-react";
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import {
  BookMarked,
  FileText,
  CheckCircle2,
  PencilLine,
  AlertCircle,
  ChevronRight,
  FlaskConical,
  Globe,
} from "lucide-react";

type Status = {
  label: string;
  icon: typeof CheckCircle2;
  className: string;
};

function statusOf(paper: Paper): Status {
  if (paper.submitted || paper.state === "done") {
    return {
      label: "Published",
      icon: CheckCircle2,
      className:
        "bg-green-500/15 text-green-600 dark:text-green-400 border-green-500/30",
    };
  }
  if (paper.state === "error") {
    return {
      label: "Error",
      icon: AlertCircle,
      className:
        "bg-red-500/15 text-red-600 dark:text-red-400 border-red-500/30",
    };
  }
  return {
    label: "Draft",
    icon: PencilLine,
    className:
      "bg-amber-500/15 text-amber-600 dark:text-amber-400 border-amber-500/30",
  };
}

function StatusBadge({ paper }: { paper: Paper }) {
  const s = statusOf(paper);
  const Icon = s.icon;
  return (
    <Badge className={`${s.className} gap-1`}>
      <Icon className="w-3.5 h-3.5" /> {s.label}
    </Badge>
  );
}

type Environment = Paper["environment"];

const ENV_META: Record<
  Environment,
  { label: string; className: string; icon: typeof Globe }
> = {
  production: {
    label: "Production",
    className:
      "bg-blue-500/15 text-blue-600 dark:text-blue-400 border-blue-500/30",
    icon: Globe,
  },
  sandbox: {
    label: "Sandbox",
    className:
      "bg-purple-500/15 text-purple-600 dark:text-purple-400 border-purple-500/30",
    icon: FlaskConical,
  },
};

function EnvBadge({ environment }: { environment: Environment }) {
  const meta = ENV_META[environment];
  const Icon = meta.icon;
  return (
    <Badge className={`${meta.className} gap-1`}>
      <Icon className="w-3.5 h-3.5" /> {meta.label}
    </Badge>
  );
}

/** Versions of one paper that live in a single Zenodo world. */
type EnvSection = {
  environment: Environment;
  versions: Paper[];
};

/**
 * A logical paper grouped ACROSS environments. Sandbox and production are
 * separate id/concept spaces, so the shared identity is the (normalized) title;
 * each environment's versions are kept in their own section.
 */
type PaperGroup = {
  key: string;
  title: string;
  creators: Paper["creators"];
  sections: EnvSection[];
  latest: Paper;
};

function recency(p: Paper): number {
  const t = p.modifiedAt ?? p.createdAt ?? p.publicationDate;
  const ms = t ? Date.parse(t) : NaN;
  return Number.isNaN(ms) ? 0 : ms;
}

function titleKey(title: string): string {
  return title.trim().toLowerCase().replace(/\s+/g, " ");
}

// Production is shown before sandbox within each paper card.
const ENV_ORDER: Environment[] = ["production", "sandbox"];

/**
 * A Zenodo version chain within ONE world. Identity is the concept id (the
 * stable id shared by all versions of a record) — NOT the title — so a record
 * whose title changes between versions stays one chain.
 */
type ConceptGroup = {
  environment: Environment;
  versions: Paper[];
  latest: Paper;
};

function conceptKey(p: Paper): string {
  // conceptRecid groups all versions of a record; fall back to the concept DOI,
  // then to the record id (a standalone record with no concept).
  const concept = p.conceptRecid ?? p.conceptDoi ?? String(p.id);
  return `${p.environment}::${concept}`;
}

function byRecencyThenId(a: Paper, b: Paper): number {
  return recency(b) - recency(a) || b.id - a.id;
}

function groupPapers(papers: Paper[]): PaperGroup[] {
  // 1) Build per-world version chains keyed by concept id (immune to renames).
  const concepts = new Map<string, Paper[]>();
  for (const p of papers) {
    const key = conceptKey(p);
    const arr = concepts.get(key);
    if (arr) arr.push(p);
    else concepts.set(key, [p]);
  }

  const conceptGroups: ConceptGroup[] = [];
  for (const versions of concepts.values()) {
    const sorted = [...versions].sort(byRecencyThenId);
    conceptGroups.push({
      environment: sorted[0].environment,
      versions: sorted,
      latest: sorted[0],
    });
  }

  // 2) Cross-link concept chains (incl. across worlds) into one logical paper by
  //    the normalized title of each chain's latest version. Title is only used to
  //    ASSOCIATE whole chains, never to define a chain — so unrelated same-title
  //    records may co-list, but a true chain is never split.
  const byTitle = new Map<string, ConceptGroup[]>();
  for (const cg of conceptGroups) {
    const key = titleKey(cg.latest.title);
    const arr = byTitle.get(key);
    if (arr) arr.push(cg);
    else byTitle.set(key, [cg]);
  }

  const groups: PaperGroup[] = [];
  for (const [key, cgs] of byTitle) {
    const sections: EnvSection[] = [];
    for (const environment of ENV_ORDER) {
      const versions = cgs
        .filter((cg) => cg.environment === environment)
        .flatMap((cg) => cg.versions)
        .sort(byRecencyThenId);
      if (versions.length > 0) sections.push({ environment, versions });
    }
    const latest = cgs
      .map((cg) => cg.latest)
      .sort(byRecencyThenId)[0];
    groups.push({
      key,
      title: latest.title,
      creators: latest.creators,
      sections,
      latest,
    });
  }

  groups.sort((a, b) => recency(b.latest) - recency(a.latest));
  return groups;
}

function StatChip({ label, value }: { label: string; value: number }) {
  return (
    <div className="rounded-lg border bg-card px-4 py-3">
      <div className="text-2xl font-semibold tabular-nums">{value}</div>
      <div className="text-xs text-muted-foreground">{label}</div>
    </div>
  );
}

function VersionRow({ paper }: { paper: Paper }) {
  return (
    <Link href={`/papers/${paper.id}?env=${paper.environment}`}>
      <div className="group/row flex items-center gap-3 rounded-md px-3 py-2.5 -mx-1 cursor-pointer hover:bg-muted/60 transition-colors">
        <Badge
          variant="outline"
          className="font-mono text-[11px] shrink-0 min-w-[3.5rem] justify-center"
        >
          {paper.version ? `v${paper.version}` : "—"}
        </Badge>
        <StatusBadge paper={paper} />
        <div className="min-w-0 flex-1 flex flex-wrap items-center gap-x-3 gap-y-0.5 text-xs text-muted-foreground">
          {paper.publicationDate && <span>{paper.publicationDate}</span>}
          {(paper.doi || paper.reservedDoi) && (
            <span className="font-mono truncate">
              {paper.doi ?? `${paper.reservedDoi} (reserved)`}
            </span>
          )}
          <span>
            {paper.files.length} file{paper.files.length === 1 ? "" : "s"}
          </span>
        </div>
        <ChevronRight className="w-4 h-4 text-muted-foreground/50 shrink-0 group-hover/row:text-muted-foreground transition-colors" />
      </div>
    </Link>
  );
}

function PaperCard({ group }: { group: PaperGroup }) {
  const { latest } = group;
  return (
    <Card className="overflow-hidden">
      <CardContent className="p-0">
        <div className="flex items-start gap-4 p-5">
          <div className="w-10 h-10 rounded bg-muted flex items-center justify-center flex-shrink-0">
            <FileText className="w-5 h-5 text-muted-foreground" />
          </div>
          <div className="min-w-0 flex-1">
            <div className="flex items-start justify-between gap-3">
              <Link href={`/papers/${latest.id}?env=${latest.environment}`}>
                <h2 className="font-medium leading-snug line-clamp-2 cursor-pointer hover:underline">
                  {group.title}
                </h2>
              </Link>
              <div className="flex items-center gap-1.5 shrink-0">
                {group.sections.map((s) => (
                  <EnvBadge key={s.environment} environment={s.environment} />
                ))}
              </div>
            </div>
            {group.creators && group.creators.length > 0 && (
              <div className="mt-1.5 text-xs text-muted-foreground">
                <span className="truncate max-w-full">
                  {group.creators.map((c) => c.name).join(", ")}
                </span>
              </div>
            )}
          </div>
        </div>

        {group.sections.map((section) => {
          const meta = ENV_META[section.environment];
          const Icon = meta.icon;
          return (
            <div
              key={section.environment}
              className="border-t bg-muted/20 px-5 py-3"
            >
              <div className="flex items-center gap-1.5 text-[11px] font-medium uppercase tracking-wide text-muted-foreground mb-1">
                <Icon className="w-3 h-3" /> {meta.label}
                <span className="text-muted-foreground/60">
                  · {section.versions.length} version
                  {section.versions.length === 1 ? "" : "s"}
                </span>
              </div>
              <div className="space-y-0.5">
                {section.versions.map((v) => (
                  <VersionRow key={`${v.environment}-${v.id}`} paper={v} />
                ))}
              </div>
            </div>
          );
        })}
      </CardContent>
    </Card>
  );
}

export default function Papers() {
  const { data: papers, isLoading, isError } = useListPapers();

  const groups = papers ? groupPapers(papers) : [];
  const isPublished = (p: Paper) => p.submitted || p.state === "done";
  const publishedCount = papers?.filter(isPublished).length ?? 0;
  const draftCount =
    papers?.filter((p) => !isPublished(p) && p.state !== "error").length ?? 0;
  const sandboxCount =
    papers?.filter((p) => p.environment === "sandbox").length ?? 0;

  return (
    <div className="max-w-5xl mx-auto px-6 py-10">
      <div className="flex items-start gap-3 mb-6">
        <div className="w-10 h-10 rounded-lg bg-primary/10 text-primary flex items-center justify-center">
          <BookMarked className="w-5 h-5" />
        </div>
        <div className="flex-1">
          <h1 className="text-2xl font-semibold tracking-tight">Papers</h1>
          <p className="text-sm text-muted-foreground">
            Every paper across both Zenodo worlds, grouped by record with its
            production and sandbox versions and publication status.
          </p>
        </div>
        <Link href="/evaluate">
          <Button className="gap-2 shrink-0">
            <FlaskConical className="w-4 h-4" />
            Evaluate a paper
          </Button>
        </Link>
      </div>

      {!isLoading && !isError && papers && papers.length > 0 && (
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 mb-8">
          <StatChip label="Papers" value={groups.length} />
          <StatChip label="Published versions" value={publishedCount} />
          <StatChip label="Drafts" value={draftCount} />
          <StatChip label="Sandbox versions" value={sandboxCount} />
        </div>
      )}

      <div className="space-y-4">
        {isLoading && (
          <>
            {[0, 1, 2].map((i) => (
              <Skeleton key={i} className="h-40 w-full rounded-lg" />
            ))}
          </>
        )}

        {isError && (
          <Card>
            <CardContent className="py-8 text-center text-sm text-muted-foreground">
              Could not reach Zenodo. Make sure the account token is configured.
            </CardContent>
          </Card>
        )}

        {!isLoading && !isError && papers && papers.length === 0 && (
          <Card>
            <CardContent className="py-8 text-center text-sm text-muted-foreground">
              No depositions found in the connected Zenodo account yet.
            </CardContent>
          </Card>
        )}

        {!isLoading &&
          !isError &&
          groups.map((group) => <PaperCard key={group.key} group={group} />)}
      </div>
    </div>
  );
}
