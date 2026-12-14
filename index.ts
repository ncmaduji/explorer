import { exploreQuestion } from "./exploreQuestion.ts";

const prompt = process.argv.slice(2).join(" ").trim();
if (!prompt) {
  console.error('Usage: npm start -- "your prompt"');
  process.exit(1);
}

const result = await exploreQuestion(prompt);
console.log(result.answer);
if (result.status === "failed") process.exit(1);
