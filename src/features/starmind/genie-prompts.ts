export type GenieShortcut = {
  label: string;
  prompt: string;
};

export const geniePrompts = {
  taskBreakdown: {
    label: "Break a task into steps",
    prompt:
      "Help me break down the task I explicitly share into small, actionable steps. Suggest a manageable first step and point out any wording that may need clarification. Offer suggestions only; do not change my task.",
  },
  tasks: [
    {
      label: "Break a task into steps",
      prompt:
        "Help me break down a task I share into small, actionable steps. Suggest a manageable first step and point out any wording that may need clarification. Offer suggestions only; do not change my task.",
    },
    {
      label: "Suggest a smaller next step",
      prompt:
        "Help me choose one small, realistic next step for the task I describe. Keep the suggestion actionable and manageable.",
    },
    {
      label: "Clarify a task description",
      prompt:
        "Help me make the task description I provide clearer and easier to act on. Suggest an editable rewrite and explain what changed. Do not update TA-DA.",
    },
    {
      label: "Find a manageable approach",
      prompt:
        "Suggest a calm, practical approach for a task I describe. Include a small starting point and reasonable stopping point.",
    },
  ],
  study: [
    {
      label: "Explain a topic",
      prompt:
        "Explain the study topic I name in clear steps, then give one simple example. Ask me for the topic if I have not provided it.",
    },
    {
      label: "Make a short quiz",
      prompt:
        "Make a short quiz about the study topic I name. Ask one question at a time and wait for my answer.",
    },
    {
      label: "Suggest a revision approach",
      prompt:
        "Suggest a flexible revision approach for the topic or exam I describe, with breaks and a realistic amount of work.",
    },
    {
      label: "Simplify a difficult concept",
      prompt:
        "Explain the difficult concept I describe using simpler words and one concrete example. Ask me which concept if I have not named it.",
    },
    {
      label: "Summarize notes I paste",
      prompt:
        "Summarize the ordinary study notes I paste in my own words, keeping the key ideas concise. Do not reproduce long copyrighted passages.",
    },
    {
      label: "Explain a definition with examples",
      prompt:
        "Explain the definition I provide and give two short, original examples. Ask me for the term if I have not supplied it.",
    },
  ],
  skills: [
    {
      label: "Suggest a learning roadmap",
      prompt:
        "Suggest a beginner-friendly learning roadmap for a skill I name, with flexible milestones. Ask me which skill if I have not named it.",
    },
    {
      label: "Recommend practice exercises",
      prompt:
        "Suggest a few practical exercises for the skill I describe, increasing gently in difficulty.",
    },
    {
      label: "Explain a skill concept",
      prompt:
        "Explain the skill concept I name in simple language with one concrete example.",
    },
    {
      label: "Suggest beginner projects",
      prompt:
        "Suggest a few small beginner projects for a skill I name. Keep the materials and time commitment modest.",
    },
    {
      label: "Choose a next learning step",
      prompt:
        "Help me choose a manageable next learning step for the skill I describe. Offer options rather than adding a milestone to TA-DA.",
    },
  ],
  planner: [
    {
      label: "Break down a goal",
      prompt:
        "Help me break down a goal I describe into a few clear, flexible milestones. Do not add or change a plan in TA-DA.",
    },
    {
      label: "Suggest gentle daily activities",
      prompt:
        "Suggest a few small daily activities for a goal I describe. Keep the plan flexible, include rest and regular meals and sleep, and avoid expecting work every day.",
    },
    {
      label: "Sketch a flexible week",
      prompt:
        "Suggest a flexible weekly outline for the goal I describe, with light and open days for rest. Ask what time I have if needed.",
    },
    {
      label: "Brainstorm milestones",
      prompt:
        "Brainstorm a few realistic milestones for the goal I describe. Treat them as optional ideas, not commitments.",
    },
    {
      label: "Organize priorities",
      prompt:
        "Help me sort the priorities I provide into a short, manageable order. Leave room for rest and existing commitments.",
    },
  ],
  dreamscape: [
    {
      label: "Gather vision board ideas",
      prompt:
        "Suggest original vision-board ideas for a theme I describe. Use only the words I type here; do not assume or include saved boards or images.",
    },
    {
      label: "Explore a visual theme",
      prompt:
        "Suggest a gentle color palette, mood, and a few visual motifs for a theme I describe. Do not edit any board.",
    },
    {
      label: "Try a creative prompt",
      prompt:
        "Give me a short, original creative prompt inspired by a theme I provide.",
    },
    {
      label: "Write a short affirmation",
      prompt:
        "Help me draft a brief, grounded affirmation for a value or intention I describe. Keep it realistic and editable.",
    },
    {
      label: "Brainstorm a personal goal",
      prompt:
        "Help me brainstorm a few gentle, realistic possibilities around a goal I describe. Do not assume private details.",
    },
  ],
  rituals: [
    {
      label: "Find a hobby idea",
      prompt:
        "Suggest a few low-pressure hobby ideas based on interests or materials I choose to describe. Do not use my saved routines or schedules.",
    },
    {
      label: "Find a book to try",
      prompt:
        "Suggest book titles or genres based only on the interests and reading preferences I type here.",
    },
    {
      label: "Plan a gentle reading routine",
      prompt:
        "Suggest a flexible, low-pressure reading routine for the time I choose to share. It is fine to skip days.",
    },
    {
      label: "Think of a simple habit",
      prompt:
        "Suggest a simple, sustainable habit idea for a goal I describe. Avoid diet, weight-loss, excessive exercise, or mandatory hydration targets.",
    },
    {
      label: "Explore a learning activity",
      prompt:
        "Suggest a few enjoyable learning activities for a topic I choose. Keep them flexible and easy to pause.",
    },
  ],
} satisfies Record<string, GenieShortcut | readonly GenieShortcut[]>;
