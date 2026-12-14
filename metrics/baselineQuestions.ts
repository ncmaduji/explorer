// Representative Lookup questions across inventory, capability, explanation, and compound requests.
// Counts from earlier runs are historical context for this set. They are not a measured baseline.
export const baselineQuestions = [
  { id: "inventory-overview", question: "What can Lookup do?" },
  { id: "capability-update", question: "Can I update a note?" },
  { id: "explanation-delete", question: "How do I delete a note?" },
  { id: "compound-update-recover", question: "Can I update and recover deleted notes?" },
  { id: "compound-delete", question: "Can I delete a note, and how do I do it?" },
  { id: "compound-recover", question: "Can I recover a deleted note, and how do I do it?" },
  {
    id: "compound-semantic",
    question: "What AI capabilities does Lookup provide, and how does semantic search work internally?",
  },
] as const;
