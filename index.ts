import OpenAI from "openai";
import { toResponseInputItems } from "openai/lib/responses/ResponseInputItems";
import { logReadError, runReadFile } from "./read/runReadFile.ts";
import { readFileTool } from "./read/readFileTools.ts";
import {
  findCitations,
  validateCitation,
  type ReadLine,
} from "./read/validateCitation.ts";
import { logSearchError, runSearchFiles } from "./search/runSearchFiles.ts";
import { searchFilesTool } from "./search/searchFilesTool.ts";

const prompt = process.argv.slice(2).join(" ").trim();
if (!prompt) {
  console.error('Usage: npm start -- "your prompt"');
  process.exit(1);
}

const model = "gpt-6.1-terra";

const client = new OpenAI();

const tools: OpenAI.Responses.Tool[] = [searchFilesTool, readFileTool];

// Fresh record of lines actually sent to the model for this question.
const linesRead: ReadLine[] = [];

// Create a running input list we will add to over time.
let input: OpenAI.Responses.ResponseInput = [
  {
    role: "user",
    content: prompt,
  },
];

// Prompt the model with the search tool defined.
let response = await client.responses.create({
  model,
  tools,
  input,
});

// Keep calling tools until the model answers instead of requesting another one.
while (response.output.some((item) => item.type === "function_call")) {
  // Preserve model output for the next turn.
  input.push(...toResponseInputItems(response.output));

  for (const item of response.output) {
    if (item.type !== "function_call") continue;

    console.log(item.name, item.arguments);

    let output: string;
    try {
      if (item.name === "search_files") {
        const matches = await runSearchFiles(item.arguments);
        console.log("matches: ", matches);
        output = JSON.stringify(matches);
      } else if (item.name === "read_file") {
        const read = await runReadFile(item.arguments);
        console.log("lines to read: ", read.lines);
        for (const line of read.lines) {
          linesRead.push({ path: read.path, lineNumber: line.lineNumber });
        }
        output = JSON.stringify(read.lines);
      } else {
        output = `Unknown tool: ${item.name}`;
      }
    } catch (error) {
      if (item.name === "read_file") logReadError(error);
      else logSearchError(error);
      output = error instanceof Error ? error.message : `${item.name} failed`;
    }

    // Provide the tool result to the model.
    input.push({
      type: "function_call_output",
      call_id: item.call_id,
      output,
    });
  }

  response = await client.responses.create({
    model,
    instructions: "Answer using the results returned by the tools.",
    tools,
    input,
  });
}

const answer = response.output_text;
for (const citation of findCitations(answer)) {
  const result = validateCitation(citation, linesRead);
  if (result.pass) continue;

  const range =
    citation.startLine === citation.endLine
      ? `${citation.startLine}`
      : `${citation.startLine}-${citation.endLine}`;
  console.error(`Citation failed: ${citation.path}:${range}`);
  console.error(`Unread lines: ${result.unreadLines.join(", ")}`);
}

console.log(answer);
