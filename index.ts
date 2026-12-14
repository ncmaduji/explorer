import { exploreQuestion } from "./exploreQuestion.ts";
import { renderMetrics } from "./metrics/renderMetrics.ts";

const prompt = process.argv.slice(2).join(" ").trim();
if (!prompt) {
  console.error('Usage: npm start -- "your prompt"');
  process.exit(1);
}

const result = await exploreQuestion(prompt);
console.log(result.answer);
console.error(`\n${renderMetrics(result.metrics)}`);
if (result.status === "failed") process.exit(1);
