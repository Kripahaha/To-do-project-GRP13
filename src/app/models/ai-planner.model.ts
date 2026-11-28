import { Task } from './task.model';

export type AIProvider = 'gemini' | 'groq';

export interface GeneratePlanRequest {
    provider: AIProvider;
    goal: string;
    totalDays: number;
    dailyMinutes: number;
    experience: string;
    challenges: string;
    startDate: string;
}

export interface PlannedTask {
    day: number;
    title: string;
    description: string;
    estimatedMinutes: number;
    priority: 'HIGH' | 'MEDIUM' | 'LOW';
    objectiveId: number;
    completed: boolean;
    dueDate: string;
    originalTaskId?: number;
}

export interface AIPlan {
    goal: string;
    totalDays: number;
    startDate: string;
    endDate: string;
    tasks: PlannedTask[];
    limitations?: string;
}

export interface GeneratePlanResponse {
    provider: AIProvider;
    model: string;
    responseTime: number;
    plan: AIPlan;
}

export interface GoalProgress {
    totalObjectives: number;
    completedObjectives: number;
    pendingObjectives: number;
    progressPercentage: number;
}

export interface SavedGoal {
    id: string;
    goal: string;
    provider: AIProvider;
    experience: string;
    challenges: string;
    startDate: string;
    deadline: string;
    dailyMinutes: number;
    progress: GoalProgress;
    tasks: Task[];
}

export interface RescheduleRequest {
    provider: AIProvider;
    currentDate: string;
    deadline: string;
    dailyMinutes: number;
    reason: string;
}

export interface Feasibility {
    requiredMinutes: number;
    availableMinutes: number;
    shortageMinutes: number;
    isFeasible: boolean;
    recommendedDays: number;
}

export interface RescheduleResponse {
    provider: AIProvider;
    status: 'SUCCESS' | 'INSUFFICIENT_TIME';
    feasibility: Feasibility;
    previousProgress: number;
    model?: string;
    responseTime?: number;
    completedTasks?: unknown[];
    deadline?: string;
    revisedPlan?: AIPlan;
    message?: string;
    goalId?: string;
    userId?: string;
    snapshot?: string;
    dailyMinutes?: number;
    signature?: string;
}