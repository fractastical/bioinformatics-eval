import { useListNeuroEvaluations } from "@workspace/api-client-react";
import { Card, CardContent } from "@/components/ui/card";
import { Loader2, FileText, ArrowRight } from "lucide-react";
import { useLocation } from "wouter";

export default function Evaluations() {
  const [, setLocation] = useLocation();
  const { data: evaluations, isLoading } = useListNeuroEvaluations();

  return (
    <div className="max-w-6xl mx-auto space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-3xl font-bold tracking-tight">Evaluations</h1>
          <p className="text-muted-foreground">All computational neuroscience paper analyses.</p>
        </div>
      </div>

      {isLoading ? (
        <div className="flex justify-center p-12">
          <Loader2 className="w-8 h-8 animate-spin text-primary" />
        </div>
      ) : evaluations && evaluations.length > 0 ? (
        <div className="grid gap-4">
          {evaluations.map((evalItem) => (
            <Card 
              key={evalItem.id} 
              className="bg-card hover:border-primary/50 transition-colors cursor-pointer group"
              onClick={() => setLocation(`/evaluations/${evalItem.id}`)}
            >
              <CardContent className="p-5 flex items-center justify-between">
                <div className="flex items-center gap-4 flex-1">
                  <div className="w-10 h-10 rounded-lg bg-muted flex items-center justify-center shrink-0">
                    <FileText className="w-5 h-5 text-muted-foreground" />
                  </div>
                  <div className="min-w-0 flex-1">
                    <h3 className="font-semibold text-lg truncate pr-4">
                      {evalItem.title || evalItem.pdfFilename || "Untitled Paper"}
                    </h3>
                    <div className="flex items-center gap-3 mt-1.5">
                      <span className={`text-xs font-medium px-2 py-0.5 rounded-sm ${
                        evalItem.status === 'complete' ? 'bg-green-500/10 text-green-400 border border-green-500/20' :
                        evalItem.status === 'error' ? 'bg-destructive/10 text-destructive border border-destructive/20' :
                        'bg-primary/10 text-primary border border-primary/20 animate-pulse'
                      }`}>
                        {evalItem.status.toUpperCase()}
                      </span>
                      <span className="text-xs text-muted-foreground">
                        {new Date(evalItem.createdAt).toLocaleDateString()}
                      </span>
                      {evalItem.paperUrl && (
                        <span className="text-xs text-muted-foreground truncate max-w-[200px]">
                          {evalItem.paperUrl}
                        </span>
                      )}
                    </div>
                  </div>
                </div>
                <div className="flex items-center gap-6 pl-4 shrink-0">
                  {evalItem.status === 'complete' && evalItem.overallScore !== null && (
                    <div className="text-right">
                      <div className="text-2xl font-bold text-primary tracking-tighter">
                        {evalItem.overallScore}
                      </div>
                      <div className="text-[10px] text-muted-foreground uppercase tracking-wider">Score</div>
                    </div>
                  )}
                  <ArrowRight className="w-5 h-5 text-muted-foreground group-hover:text-primary transition-colors transform group-hover:translate-x-1" />
                </div>
              </CardContent>
            </Card>
          ))}
        </div>
      ) : (
        <div className="text-center p-12 border border-dashed rounded-lg border-border text-muted-foreground">
          No evaluations found.
        </div>
      )}
    </div>
  );
}
