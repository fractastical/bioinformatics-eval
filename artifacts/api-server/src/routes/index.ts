import { Router, type IRouter } from "express";
import healthRouter from "./health";
import evaluationsRouter from "./evaluations";
import codeAnalysesRouter from "./codeAnalyses";
import outreachRouter from "./outreach";
import reviewersRouter from "./reviewers";
import papersRouter from "./papers";
import segmentVideosRouter from "./segmentVideos";
import neuroEvaluationsRouter from "./neuro/evaluations";
import neuroModelAnalysesRouter from "./neuro/modelAnalyses";
import neuroOutreachRouter from "./neuro/outreach";

const router: IRouter = Router();

router.use(healthRouter);
router.use(evaluationsRouter);
router.use("/evaluations/:id/code-analyses", codeAnalysesRouter);
router.use("/evaluations/:id/outreach", outreachRouter);
router.use("/reviewers", reviewersRouter);
router.use("/papers", papersRouter);
router.use(segmentVideosRouter);
router.use("/neuro", neuroEvaluationsRouter);
router.use("/neuro/evaluations/:id/model-analyses", neuroModelAnalysesRouter);
router.use("/neuro/evaluations/:id/outreach", neuroOutreachRouter);

export default router;
