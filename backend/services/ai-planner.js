import "dotenv/config";
import { GoogleGenAI } from "@google/genai";
import Groq from "groq-sdk";

// Initialize Gemini
const gemini = new GoogleGenAI({
    apiKey: process.env.GEMINI_API_KEY
});

// Initialize Groq
const groq = new Groq({
    apiKey: process.env.GROQ_API_KEY
});

// Model configuration
const MODELS = {
    gemini: "gemini-3.5-flash-lite",
    groq: "openai/gpt-oss-20b"
};

function buildPrompt(goal, totalDays, dailyMinutes, experience, challenges) {
    return `
    You are an AI goal-to-action planner.

    Create a realistic and achievable action plan
    based on the following user requirements:

    Goal: ${goal}
    Duration: ${totalDays} days
    Available time per day: ${dailyMinutes} minutes
    Current experience: ${experience}
    Personal challenges: ${challenges}

    Follow these rules:
    1. Generate one actionable task per day.
    2. Do not exceed the daily available time.
    3. Arrange tasks in a logical sequence.
    4. Consider the user's experience and challenges.
    5. Assign appropriate priorities.
    6. Keep the tasks realistic and achievable.

    Return only a JSON object containing:
    - goal
    - totalDays
    - tasks (an array of tasks)

    Each task must contain:
    - day
    - title
    - description
    - estimatedMinutes
    - priority (HIGH, MEDIUM or LOW)
    `;
}

function validateInput(goal, totalDays, dailyMinutes) {

    if (typeof goal !== "string" || !goal.trim()) {
        throw new Error("Goal cannot be empty.");
    }

    if (
        !Number.isInteger(totalDays) ||
        totalDays < 1 ||
        totalDays > 90
    ) {
        throw new Error(
            "Duration must be between 1 and 90 days."
        );
    }

    if (
        !Number.isInteger(dailyMinutes) ||
        dailyMinutes < 5 ||
        dailyMinutes > 1440
    ) {
        throw new Error(
            "Daily available time must be between 5 and 1440 minutes."
        );
    }

    return true;
}

function validatePlan(plan, totalDays, dailyMinutes) {

    if (
        !plan ||
        typeof plan.goal !== "string" ||
        !plan.goal.trim() ||
        plan.totalDays !== totalDays ||
        !Array.isArray(plan.tasks) ||
        plan.tasks.length !== totalDays
    ) {
        throw new Error("Invalid plan structure.");
    }

    for (const [index, task] of plan.tasks.entries()) {

        if (
            !task ||
            task.day !== index + 1 ||
            typeof task.title !== "string" ||
            !task.title.trim() ||
            typeof task.description !== "string" ||
            !task.description.trim() ||
            !Number.isInteger(task.estimatedMinutes) ||
            task.estimatedMinutes <= 0 ||
            task.estimatedMinutes > dailyMinutes ||
            !["HIGH", "MEDIUM", "LOW"].includes(task.priority)
        ) {
            throw new Error(
                `Invalid task on day ${index + 1}`
            );
        }
    }

    return true;
}

async function generatePlan(
    provider,
    goal,
    totalDays,
    dailyMinutes,
    experience = "Beginner",
    challenges = "None"
) {
    // Step 1: Validate user inputs
    validateInput(goal, totalDays, dailyMinutes);

    // Step 2: Construct the prompt
    const prompt = buildPrompt(
        goal,
        totalDays,
        dailyMinutes,
        experience,
        challenges
    );

    let responseText;

    // Step 3: Start measuring response time
    const startTime = performance.now();

    // Step 4: Call the selected AI provider
    if (provider === "gemini") {

        const response = await gemini.models.generateContent({
            model: MODELS.gemini,
            contents: prompt,
            config: {
                responseMimeType: "application/json"
            }
        });

        responseText = response.text;

    } else if (provider === "groq") {

        const response = await groq.chat.completions.create({
            model: MODELS.groq,
            messages: [
                {
                    role: "user",
                    content: prompt
                }
            ],
            response_format: {
                type: "json_object"
            }
        });

        responseText = response.choices[0].message.content;

    } else {
        throw new Error("Invalid AI provider.");
    }

    // Step 5: Calculate response time
    const responseTime =
        (performance.now() - startTime) / 1000;

    // Step 6: Parse and validate AI output
    const plan = JSON.parse(responseText);

    validatePlan(plan, totalDays, dailyMinutes);

    const initializedPlan = assignObjectiveIds(plan);

    // Step 7: Return the result
    return {
        provider,
        model: MODELS[provider],
        responseTime: Number(responseTime.toFixed(2)),
        plan:initializedPlan
    };
}

function assignDeadlines(plan, startDate) {

    const start = new Date(`${startDate}T00:00:00Z`);

    if (
        Number.isNaN(start.getTime()) ||
        start.toISOString().split("T")[0] !== startDate
    ) {
        throw new Error("Invalid start date.");
    }

    const tasks = plan.tasks.map(task => {

        const dueDate = new Date(start);

        dueDate.setUTCDate(
            start.getUTCDate() + task.day - 1
        );

        return {
            ...task,
            dueDate: dueDate.toISOString().split("T")[0]
        };
    });

    return {
        ...plan,
        startDate,
        endDate: tasks[tasks.length - 1].dueDate,
        tasks
    };
}

function calculateProgress(tasks) {

    const totalTasks = tasks.length;

    const completedTasks = tasks.filter(
        task => task.completed === true
    );

    const pendingTasks = tasks.filter(
        task => task.completed !== true
    );

    const progressPercentage = totalTasks === 0
        ? 0
        : Math.round(
            (completedTasks.length / totalTasks) * 100
        );

    return {
        totalTasks,
        completedCount: completedTasks.length,
        pendingCount: pendingTasks.length,
        progressPercentage,
        completedTasks,
        pendingTasks
    };
}

function calculateRemainingDays(currentDate, deadline) {

    const current = new Date(`${currentDate}T00:00:00Z`);
    const end = new Date(`${deadline}T00:00:00Z`);

    if (
        Number.isNaN(current.getTime()) ||
        Number.isNaN(end.getTime()) ||
        current.toISOString().split("T")[0] !== currentDate ||
        end.toISOString().split("T")[0] !== deadline
    ) {
        throw new Error("Invalid date.");
    }

    if (end < current) {
        throw new Error("Deadline cannot be in the past.");
    }

    const difference = end.getTime() - current.getTime();

    const remainingDays = difference / 86400000 + 1;

    return remainingDays;
}


function buildAdaptivePrompt(
    goal,
    tasks,
    remainingDays,
    dailyMinutes,
    reason
) {
    const progress = calculateProgress(tasks);

    const pendingTasks = progress.pendingTasks.map(
    (task, index) => ({
        originalTaskId: index + 1,
        title: task.title,
        description: task.description,
        estimatedMinutes: task.estimatedMinutes,
        priority: task.priority,
        dueDate: task.dueDate
    })
);

    return `
    You are an AI adaptive goal-to-action planner.

    Original goal: ${goal}

    Completed tasks:
    ${JSON.stringify(progress.completedTasks)}

    Pending tasks:
    ${JSON.stringify(pendingTasks)}

    Available days: ${remainingDays}
    Available minutes per day: ${dailyMinutes}
    Reason for adjustment: ${reason}

    Follow these rules:

    1. Do not repeat completed tasks.
    2. Reschedule only pending objectives.
    3. Split difficult tasks into smaller tasks if necessary.
    4. Multiple tasks per day are allowed.
    5. Combined task duration on any day must not
       exceed the daily available minutes.
    6. Day numbers must be between 1 and ${remainingDays}.
    7. Copy the originalTaskId exactly from the corresponding
       pending task. Valid IDs range from 1 to
       ${pendingTasks.length}.
       Never invent or renumber IDs.
       Multiple subtasks may share the same originalTaskId.
    8. Maintain a logical sequence.
    9. Clearly explain if the remaining goal cannot
       realistically be completed within the deadline.
    10. Do not silently discard pending objectives.

    Return only a JSON object containing:
    - goal
    - totalDays
    - limitations (string)
    - tasks (array)

    Each revised task must contain:
    - originalTaskId
    - day
    - title
    - description
    - estimatedMinutes
    - priority (HIGH, MEDIUM or LOW)
    `;
}

function validateAdaptivePlan(
    plan,
    remainingDays,
    dailyMinutes,
    pendingCount
) {
    if (
        !plan ||
        typeof plan.goal !== "string" ||
        !plan.goal.trim() ||
        plan.totalDays !== remainingDays ||
        typeof plan.limitations !== "string" ||
        !Array.isArray(plan.tasks) ||
        plan.tasks.length === 0
    ) {
        throw new Error("Invalid adaptive plan structure.");
    }

    const dailyTotals = {};
    const coveredTasks = new Set();

    for (const task of plan.tasks) {

        if (
            !task ||
            !Number.isInteger(task.originalTaskId) ||
            task.originalTaskId < 1 ||
            task.originalTaskId > pendingCount ||
            !Number.isInteger(task.day) ||
            task.day < 1 ||
            task.day > remainingDays ||
            typeof task.title !== "string" ||
            !task.title.trim() ||
            typeof task.description !== "string" ||
            !task.description.trim() ||
            !Number.isInteger(task.estimatedMinutes) ||
            task.estimatedMinutes <= 0 ||
            task.estimatedMinutes > dailyMinutes ||
            !["HIGH", "MEDIUM", "LOW"].includes(task.priority)
        ) {
        
            throw new Error("Invalid revised task.");
        }

        dailyTotals[task.day] =
            (dailyTotals[task.day] || 0) +
            task.estimatedMinutes;

        if (dailyTotals[task.day] > dailyMinutes) {
            throw new Error(
                `Daily time limit exceeded on day ${task.day}.`
            );
        }

        coveredTasks.add(task.originalTaskId);
    }

    if (coveredTasks.size !== pendingCount) {
        throw new Error("Some pending objectives are missing.");
    }

    return true;
}

async function reschedulePlan(
    provider,
    goal,
    tasks,
    currentDate,
    deadline,
    dailyMinutes,
    reason = "Change in availability"
) {
    // Step 1: Calculate available days
    const remainingDays = calculateRemainingDays(
        currentDate,
        deadline
    );

    // Step 2: Validate inputs
    validateInput(goal, remainingDays, dailyMinutes);

    // Step 3: Calculate existing progress
    const progress = calculateProgress(tasks);

    const objectiveProgress = calculateObjectiveProgress(tasks);

    if (progress.pendingCount === 0) {
        throw new Error("No pending tasks to reschedule.");
    }

    const feasibility = calculateFeasibility(
    tasks,
    remainingDays,
    dailyMinutes
);

if (!feasibility.isFeasible) {
    return {
        provider,
        status: "INSUFFICIENT_TIME",
        previousProgress: objectiveProgress.progressPercentage,
        feasibility,
        message: "The remaining estimated workload exceeds your available time. Consider extending your deadline or increasing your daily availability."
    };
}

    // Step 4: Construct adaptive prompt
    const prompt = buildAdaptivePrompt(
        goal,
        tasks,
        remainingDays,
        dailyMinutes,
        reason
    );

    let responseText;
    const startTime = performance.now();

    // Step 5: Call selected AI provider
    if (provider === "gemini") {

        const response = await gemini.models.generateContent({
            model: MODELS.gemini,
            contents: prompt,
            config: {
                responseMimeType: "application/json"
            }
        });

        responseText = response.text;

    } else if (provider === "groq") {

        const response = await groq.chat.completions.create({
            model: MODELS.groq,
            messages: [
                {
                    role: "user",
                    content: prompt
                }
            ],
            response_format: {
                type: "json_object"
            },
            max_completion_tokens: 4096
        });

        responseText = response.choices[0].message.content;

    } else {
        throw new Error("Invalid AI provider.");
    }

    const responseTime =
        (performance.now() - startTime) / 1000;

    // Step 6: Parse and validate revised plan
    const plan = JSON.parse(responseText);

    validateAdaptivePlan(
        plan,
        remainingDays,
        dailyMinutes,
        progress.pendingCount
    );

    // Step 7: Sort tasks by scheduled day
    plan.tasks.sort((a, b) => a.day - b.day);

    plan.tasks = plan.tasks.map(task => {

    const originalTask =
        progress.pendingTasks[task.originalTaskId - 1];

    return {
        ...task,
        objectiveId: originalTask.objectiveId,
        completed: false
    };
});

    // Step 8: Assign actual due dates
    const scheduledPlan = assignDeadlines(
        plan,
        currentDate
    );

    // Step 9: Return revised plan
    return {
        provider,
        status: "SUCCESS",
        feasibility,
        model: MODELS[provider],
        responseTime: Number(responseTime.toFixed(2)),
        previousProgress: objectiveProgress.progressPercentage,
        completedTasks: progress.completedTasks,
        deadline,
        revisedPlan: {
    ...scheduledPlan,
    endDate: deadline
}
    };
}

function calculateObjectiveProgress(tasks) {

    const objectives = new Map();

    for (const task of tasks) {

        const id = task.objectiveId;

        if (id === undefined || id === null) {
            throw new Error("Missing objective ID.");
        }

        if (!objectives.has(id)) {
            objectives.set(id, []);
        }

        objectives.get(id).push(task);
    }

    let completedObjectives = 0;

    for (const group of objectives.values()) {

        if (group.every(task => task.completed === true)) {
            completedObjectives++;
        }
    }

    const totalObjectives = objectives.size;

    return {
        totalObjectives,
        completedObjectives,
        pendingObjectives:
            totalObjectives - completedObjectives,
        progressPercentage: totalObjectives === 0
            ? 0
            : Math.round(
                completedObjectives / totalObjectives * 100
            )
    };
}

function assignObjectiveIds(plan) {
    return {
        ...plan,
        tasks: plan.tasks.map((task, index) => ({
            ...task,
            objectiveId: index + 1,
            completed: false
        }))
    };
}

function calculateFeasibility(tasks, remainingDays, dailyMinutes) {

    const pendingTasks = tasks.filter(
        task => task.completed !== true
    );

    const requiredMinutes = pendingTasks.reduce(
        (total, task) => total + task.estimatedMinutes,
        0
    );

    const availableMinutes = remainingDays * dailyMinutes;

    const shortageMinutes = Math.max(
        0,
        requiredMinutes - availableMinutes
    );

    return {
        requiredMinutes,
        availableMinutes,
        shortageMinutes,
        isFeasible: shortageMinutes === 0,
        recommendedDays: Math.ceil(
            requiredMinutes / dailyMinutes
        )
    };
}

export {
    generatePlan,
    assignDeadlines,
    calculateProgress,
    calculateRemainingDays,
    reschedulePlan,
    calculateObjectiveProgress
};