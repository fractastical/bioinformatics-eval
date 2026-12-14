import { Switch, Route, Router as WouterRouter } from "wouter";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { Toaster } from "@/components/ui/toaster";
import { TooltipProvider } from "@/components/ui/tooltip";
import NotFound from "@/pages/not-found";
import Home from "@/pages/home";
import Evaluations from "@/pages/evaluations";
import EvaluationDetail from "@/pages/evaluation-detail";
import CodeAnalysisDetail from "@/pages/code-analysis";
import Dashboard from "@/pages/dashboard";
import Reviewers from "@/pages/reviewers";
import Papers from "@/pages/papers";
import PaperDetail from "@/pages/paper-detail";
import Layout from "@/components/layout";

const queryClient = new QueryClient();

function Router() {
  return (
    <Layout>
      <Switch>
        <Route path="/" component={Papers} />
        <Route path="/papers" component={Papers} />
        <Route path="/papers/:id" component={PaperDetail} />
        <Route path="/evaluate" component={Home} />
        <Route path="/evaluations" component={Evaluations} />
        <Route path="/evaluations/:id" component={EvaluationDetail} />
        <Route path="/evaluations/:id/code/:analysisId" component={CodeAnalysisDetail} />
        <Route path="/dashboard" component={Dashboard} />
        <Route path="/reviewers" component={Reviewers} />
        <Route component={NotFound} />
      </Switch>
    </Layout>
  );
}

function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <TooltipProvider>
        <WouterRouter base={import.meta.env.BASE_URL.replace(/\/$/, "")}>
          <Router />
        </WouterRouter>
        <Toaster />
      </TooltipProvider>
    </QueryClientProvider>
  );
}

export default App;