import {
    createHash,
    createHmac,
    timingSafeEqual
} from 'node:crypto';
function verifyProposal(signedProposal) {
    const { signature, ...proposal } = signedProposal;

    if (
        typeof signature !== 'string' ||
        !/^[a-f0-9]{64}$/.test(signature)
    ) {
        return false;
    }

    const expectedSignature = signProposal(proposal);

    return timingSafeEqual(
        Buffer.from(signature, 'hex'),
        Buffer.from(expectedSignature, 'hex')
    );
}
function signProposal(proposal) {
    return createHmac('sha256', process.env.JWT_SECRET)
        .update(JSON.stringify(proposal))
        .digest('hex');
}
function createTaskSnapshot(tasks) {
    const snapshot = tasks
        .map(task => ({
            id: task.id,
            objectiveId: task.objective_id,
            title: task.title,
            description: task.description,
            status: task.status,
            priority: task.priority,
            dueDate: task.due_date,
            estimatedMinutes: task.estimated_minutes,
            updatedAt: task.updated_at
        }))
        .sort((a, b) => a.id - b.id);

    return createHash('sha256')
        .update(JSON.stringify(snapshot))
        .digest('hex');
}
import db from '../db.js';
import {
    calculateObjectiveProgress,
    reschedulePlan
} from './ai-planner.js';
import { toTask } from '../mappers.js';

// Save a new goal and its tasks
export async function saveGoal(userId, provider, plan, preferences) {
    return db.transaction(async (trx) => {

        const [goal] = await trx('goals')
            .insert({
                user_id: userId,
                goal: plan.goal,
                provider: provider,
                experience: preferences.experience,
                challenges: preferences.challenges,
                start_date: plan.startDate,
                deadline: plan.endDate,
                daily_minutes: preferences.dailyMinutes
            })
            .returning('*');

        const tasks = plan.tasks.map(task => ({
            user_id: userId,
            goal_id: goal.id,
            objective_id: task.objectiveId,
            title: task.title,
            description: task.description,
            priority: task.priority.charAt(0).toUpperCase()
                + task.priority.slice(1).toLowerCase(),
            due_date: task.dueDate,
            estimated_minutes: task.estimatedMinutes,
            status: 'Pending'
        }));

        const savedTasks = await trx('tasks')
            .insert(tasks)
            .returning('*');

        return {
            goal,
            tasks: savedTasks
        };
    });
}

// Retrieve goals and calculate current progress
export async function getGoals(userId) {
    const goals = await db('goals')
        .where({ user_id: userId })
        .orderBy('created_at', 'desc');

    const tasks = await db('tasks')
        .where({ user_id: userId })
        .whereNotNull('goal_id')
        .orderBy('due_date', 'asc')
        .orderBy('id', 'asc');

    return goals.map(goal => {
        const goalTasks = tasks.filter(
            task => task.goal_id === goal.id
        );

        const progressTasks = goalTasks.map(task => ({
            objectiveId: task.objective_id,
            completed: task.status === 'Completed'
        }));

        const progress = calculateObjectiveProgress(progressTasks);

        return {
            id: String(goal.id),
            goal: goal.goal,
            provider: goal.provider,
            experience: goal.experience,
            challenges: goal.challenges,
            startDate: goal.start_date,
            deadline: goal.deadline,
            dailyMinutes: goal.daily_minutes,
            progress,
            tasks: goalTasks.map(toTask)
        };
    });
}

// Generate an adaptive plan using saved tasks
export async function generateRevisedPlan(
    userId,
    goalId,
    provider,
    currentDate,
    deadline,
    dailyMinutes,
    reason
) {
    const goal = await db('goals')
        .where({
            id: goalId,
            user_id: userId
        })
        .first();

    if (!goal) {
        return null;
    }

    const tasks = await db('tasks')
        .where({
            goal_id: goalId,
            user_id: userId
        })
        .orderBy('due_date', 'asc')
        .orderBy('id', 'asc');

    const plannerTasks = tasks.map(task => ({
        id: String(task.id),
        objectiveId: task.objective_id,
        title: task.title,
        description: task.description,
        estimatedMinutes: task.estimated_minutes,
        priority: task.priority.toUpperCase(),
        dueDate: task.due_date,
        completed: task.status === 'Completed'
    }));

    const result = await reschedulePlan(
    provider,
    goal.goal,
    plannerTasks,
    currentDate,
    deadline,
    dailyMinutes,
    reason
);

const proposal = {
    ...result,
    goalId: String(goalId),
    userId: String(userId),
    snapshot: createTaskSnapshot(tasks),
    dailyMinutes
};

return {
    ...proposal,
    signature: signProposal(proposal)
};
}
export async function applyRevisedPlan(
    userId,
    goalId,
    proposal
) {
    if (
        !proposal ||
        proposal.status !== 'SUCCESS' ||
        !verifyProposal(proposal)
    ) {
        throw new Error('Invalid revised proposal.');
    }

    if (
        proposal.userId !== String(userId) ||
        proposal.goalId !== String(goalId)
    ) {
        throw new Error('Invalid proposal ownership.');
    }

    return db.transaction(async (trx) => {

        const goal = await trx('goals')
            .where({
                id: goalId,
                user_id: userId
            })
            .forUpdate()
            .first();

        if (!goal) {
            throw new Error('Goal not found.');
        }

        const tasks = await trx('tasks')
            .where({
                goal_id: goalId,
                user_id: userId
            })
            .forUpdate();

        if (
            createTaskSnapshot(tasks) !== proposal.snapshot
        ) {
            throw new Error(
                'Plan has changed. Generate a new proposal.'
            );
        }

        const revisedTasks = proposal.revisedPlan.tasks;

        if (revisedTasks.some(task =>
            task.title.length > 200
        )) {
            throw new Error('Revised task title is too long.');
        }

        await trx('tasks')
            .where({
                goal_id: goalId,
                user_id: userId,
                status: 'Pending'
            })
            .del();

        const newTasks = revisedTasks.map(task => ({
            user_id: userId,
            goal_id: goalId,
            objective_id: task.objectiveId,
            title: task.title,
            description: task.description,
            priority:
                task.priority.charAt(0).toUpperCase() +
                task.priority.slice(1).toLowerCase(),
            due_date: task.dueDate,
            estimated_minutes: task.estimatedMinutes,
            status: 'Pending'
        }));

        await trx('tasks').insert(newTasks);

        await trx('goals')
            .where({
                id: goalId,
                user_id: userId
            })
            .update({
                provider: proposal.provider,
                deadline: proposal.deadline,
                daily_minutes: proposal.dailyMinutes,
                updated_at: trx.fn.now()
            });

        return {
            message: 'Revised plan applied successfully.',
            goalId: String(goalId)
        };
    });
}

// Delete a goal and all its associated tasks
export async function deleteGoal(userId, goalId) {
    const deleted = await db('goals')
        .where({
            id: goalId,
            user_id: userId
        })
        .del();

    return deleted > 0;
}
