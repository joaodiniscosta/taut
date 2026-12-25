// Runs the model away from the page, so that the page never stutters.
import { CreateMLCEngine } from "@mlc-ai/web-llm";
import { serve } from "./thinking";

serve(self, CreateMLCEngine);
