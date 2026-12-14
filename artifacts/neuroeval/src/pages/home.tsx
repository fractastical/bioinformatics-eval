import { useState } from "react";
import { useLocation } from "wouter";
import { useCreateNeuroEvaluation, useListNeuroEvaluations } from "@workspace/api-client-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { BrainCircuit, Upload, Link as LinkIcon, Loader2, ArrowRight, FileText } from "lucide-react";
import { useToast } from "@/hooks/use-toast";

export default function Home() {
  const [, setLocation] = useLocation();
  const { toast } = useToast();
  const [url, setUrl] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [isUploading, setIsUploading] = useState(false);

  const createEval = useCreateNeuroEvaluation();
  const { data: recentEvals, isLoading: isLoadingRecent } = useListNeuroEvaluations();

  const handleUrlSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!url) return;

    createEval.mutate(
      { data: { paperUrl: url } },
      {
        onSuccess: (data) => {
          toast({ title: "Evaluation started" });
          setLocation(`/evaluations/${data.id}`);
        },
        onError: () => {
          toast({ title: "Failed to start evaluation", variant: "destructive" });
        },
      }
    );
  };

  const handleFileUpload = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!file) return;

    setIsUploading(true);
    try {
      const formData = new FormData();
      formData.append("file", file);
      
      const res = await fetch("/api/neuro/evaluations/upload", {
        method: "POST",
        body: formData,
      });
      
      if (!res.ok) throw new Error("Upload failed");
      
      const data = await res.json();
      toast({ title: "PDF uploaded successfully" });
      setLocation(`/evaluations/${data.id}`);
    } catch (err) {
      toast({ title: "Failed to upload PDF", variant: "destructive" });
    } finally {
      setIsUploading(false);
    }
  };

  return (
    <div className="max-w-4xl mx-auto space-y-8 animate-in fade-in zoom-in duration-500">
      <div className="space-y-2">
        <h1 className="text-4xl font-extrabold tracking-tight">Evaluate Neural Models</h1>
        <p className="text-lg text-muted-foreground">
          Submit computational <span className="text-foreground">or biohybrid / wetware</span> neuroscience papers for rigorous reproducibility and traceability analysis.
        </p>
      </div>

      <div className="grid md:grid-cols-2 gap-6">
        <Card className="bg-card/50 backdrop-blur-sm border-primary/20">
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <LinkIcon className="w-5 h-5 text-primary" />
              Submit by URL
            </CardTitle>
            <CardDescription>Paste a link to a preprint or open-access paper.</CardDescription>
          </CardHeader>
          <CardContent>
            <form onSubmit={handleUrlSubmit} className="space-y-4">
              <Input
                placeholder="https://arxiv.org/abs/..."
                value={url}
                onChange={(e) => setUrl(e.target.value)}
                className="bg-background/50"
              />
              <Button type="submit" disabled={!url || createEval.isPending} className="w-full">
                {createEval.isPending ? <Loader2 className="w-4 h-4 mr-2 animate-spin" /> : null}
                Analyze URL
              </Button>
            </form>
          </CardContent>
        </Card>

        <Card className="bg-card/50 backdrop-blur-sm border-primary/20">
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <Upload className="w-5 h-5 text-primary" />
              Upload PDF
            </CardTitle>
            <CardDescription>Upload a local PDF file for analysis.</CardDescription>
          </CardHeader>
          <CardContent>
            <form onSubmit={handleFileUpload} className="space-y-4">
              <Input
                type="file"
                accept=".pdf"
                onChange={(e) => setFile(e.target.files?.[0] || null)}
                className="bg-background/50 file:text-primary file:font-semibold"
              />
              <Button type="submit" disabled={!file || isUploading} variant="secondary" className="w-full">
                {isUploading ? <Loader2 className="w-4 h-4 mr-2 animate-spin" /> : null}
                Analyze PDF
              </Button>
            </form>
          </CardContent>
        </Card>
      </div>

      <div className="space-y-4 pt-8">
        <h2 className="text-2xl font-bold tracking-tight border-b border-border pb-2">Recent Evaluations</h2>
        
        {isLoadingRecent ? (
          <div className="flex justify-center p-8"><Loader2 className="w-8 h-8 animate-spin text-primary" /></div>
        ) : recentEvals && recentEvals.length > 0 ? (
          <div className="grid gap-4">
            {recentEvals.slice(0, 5).map((evalItem) => (
              <Card key={evalItem.id} className="bg-card hover:bg-muted/50 transition-colors cursor-pointer" onClick={() => setLocation(`/evaluations/${evalItem.id}`)}>
                <CardContent className="p-4 flex items-center justify-between">
                  <div className="flex items-center gap-4">
                    <FileText className="w-8 h-8 text-muted-foreground" />
                    <div>
                      <h3 className="font-semibold line-clamp-1">{evalItem.title || evalItem.pdfFilename || "Untitled Paper"}</h3>
                      <div className="flex items-center gap-2 mt-1">
                        <span className={`text-xs px-2 py-0.5 rounded-full ${
                          evalItem.status === 'complete' ? 'bg-green-500/20 text-green-400' :
                          evalItem.status === 'error' ? 'bg-destructive/20 text-destructive-foreground' :
                          'bg-primary/20 text-primary'
                        }`}>
                          {evalItem.status.toUpperCase()}
                        </span>
                        <span className="text-xs text-muted-foreground">
                          {new Date(evalItem.createdAt).toLocaleDateString()}
                        </span>
                      </div>
                    </div>
                  </div>
                  <div className="flex items-center gap-4">
                    {evalItem.status === 'complete' && evalItem.overallScore !== null && (
                      <div className="text-xl font-bold text-primary">{evalItem.overallScore}/100</div>
                    )}
                    <ArrowRight className="w-5 h-5 text-muted-foreground" />
                  </div>
                </CardContent>
              </Card>
            ))}
          </div>
        ) : (
          <div className="text-center p-12 border border-dashed rounded-lg border-border text-muted-foreground">
            No recent evaluations found. Submit a paper to get started.
          </div>
        )}
      </div>
    </div>
  );
}
