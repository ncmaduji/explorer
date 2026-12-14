// Questions for the VS Code repository at ~/Desktop/vscode,
// revision 9c47e66b6fd3180b40a8166e0d5d0debdce3742f.
// Expected answers were read from that tree. The explorer has not been run
// against them: the OpenAI account returned 429 before any live Phase 6 call.
export const vscodeQuestions = [
  {
    id: "capability-command",
    kind: "capability_check",
    question: "Can VS Code core register a command by id and look that command up later?",
    expected:
      "Supported. src/vs/platform/commands/common/commands.ts CommandsRegistry.registerCommand stores the command in a Map of linked lists keyed by id. getCommand returns the first handler for that id.",
  },
  {
    id: "capability-textfile",
    kind: "capability_check",
    question:
      "Can the workbench resolve a text file into an editor model, including from an in-memory buffer or a backup?",
    expected:
      "Supported. src/vs/workbench/services/textfile/common/textFileEditorModel.ts TextFileEditorModel.resolve calls doResolve. doResolve uses options.contents when present, otherwise a backup for a new model, otherwise the file.",
  },
  {
    id: "capability-password-reset",
    kind: "capability_check",
    question:
      "Does VS Code core provide a built-in end-user password-reset or account-recovery flow?",
    expected:
      "Unsupported for this scope. A search of src finds no password-reset implementation. The phrase account recovery appears in a chat test about coalescing a GitHub sign-in invitation, not as a password-reset feature.",
  },
  {
    id: "explanation-register",
    kind: "feature_explanation",
    question: "How does CommandsRegistry.registerCommand store a command and how is that command later invoked?",
    expected:
      "commands.ts registerCommand validates metadata arguments, unshifts the command onto a per-id LinkedList, and fires onDidRegisterCommand. commandService.ts executeCommand activates onCommand:id when needed, then _tryExecuteCommand looks the command up and invokeFunction calls the handler.",
  },
  {
    id: "explanation-keybinding",
    kind: "feature_explanation",
    question:
      "How does a keystroke become a command execution, from keybinding dispatch through the command service?",
    expected:
      "abstractKeybindingService.ts _dispatch ignores keys during IME composition, then _doDispatch resolves the keybinding. On KbFound it calls ICommandService.executeCommand with the resolved command id. CommandService.executeCommand then runs the registered handler.",
  },
  {
    id: "inventory-rename",
    kind: "feature_inventory",
    question: "What commands does the editor rename contribution register?",
    expected:
      "In src/vs/editor/contrib/rename/browser/rename.ts: editor.action.rename, acceptRenameInput, acceptRenameInputWithPreview, cancelRenameInput, focusNextRenameSuggestion, focusPreviousRenameSuggestion, _executeDocumentRenameProvider, and _executePrepareRename. A complete inventory of every rename-related command outside this file is not required.",
  },
  {
    id: "compound-rename",
    kind: "compound",
    question: "Can the editor rename a symbol, and how does a rename provider get asked for edits?",
    expected:
      "Supported. RenameAction id editor.action.rename is registered from rename.ts. RenameSkeleton.provideRenameEdits calls provider.provideRenameEdits. The provider interface is provideRenameEdits on RenameProvider in src/vs/editor/common/languages.ts.",
  },
  {
    id: "explanation-startup",
    kind: "feature_explanation",
    question:
      "How does the workbench start: where services are created, where layout is initialized, and what happens before the workbench is shown?",
    expected:
      "src/vs/workbench/browser/workbench.ts startup creates the instantiation service via initServices, resolves lifecycle, storage, configuration, and notification services, sets the hover delegate, then initLayout. This is a broad trace and is expected to be expensive.",
  },
] as const;
