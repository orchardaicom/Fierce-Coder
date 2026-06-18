import { Router, type IRouter } from "express";
import healthRouter from "./health";
import runRouter from "./run";
import aiRouter from "./ai";

const router: IRouter = Router();

router.use(healthRouter);
router.use(runRouter);
router.use(aiRouter);

export default router;
