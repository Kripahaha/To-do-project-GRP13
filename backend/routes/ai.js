import {
    saveGoal,
    getGoals,
    generateRevisedPlan,
    applyRevisedPlan,
    deleteGoal
} from '../services/goal-service.js';
import { toTask } from '../mappers.js';
import { authenticate } from '../plugins/auth.js';
import {
    generatePlan,
    assignDeadlines
} from '../services/ai-planner.js';

export default async function aiRoutes(app) {

    app.addHook('preHandler', authenticate);

    app.post('/api/ai/generate-plan', {
        schema: {
            body: {
                type: 'object',
                required: [
                    'provider',
                    'goal',
                    'totalDays',
                    'dailyMinutes',
                    'startDate'
                ],
                properties: {
                    provider: {
                        type: 'string',
                        enum: ['gemini', 'groq']
                    },
                    goal: {
                        type: 'string',
                        minLength: 1,
                        maxLength: 1000
                    },
                    totalDays: {
                        type: 'integer',
                        minimum: 1,
                        maximum: 90
                    },
                    dailyMinutes: {
                        type: 'integer',
                        minimum: 5,
                        maximum: 1440
                    },
                    experience: {
                        type: 'string',
                        maxLength: 500
                    },
                    challenges: {
                        type: 'string',
                        maxLength: 1000
                    },
                    startDate: {
                        type: 'string',
                        format: 'date'
                    }
                }
            }
        }
    }, async (request, reply) => {

        const {
            provider,
            goal,
            totalDays,
            dailyMinutes,
            experience = 'Beginner',
            challenges = 'None',
            startDate
        } = request.body;

        if (!goal.trim()) {
            return reply.code(400).send({
                message: 'Goal cannot be empty.'
            });
        }

        try {
            const result = await generatePlan(
                provider,
                goal,
                totalDays,
                dailyMinutes,
                experience,
                challenges
            );

            const scheduledPlan = assignDeadlines(
                result.plan,
                startDate
            );

            return {
                ...result,
                plan: scheduledPlan
            };

        } catch (error) {

            request.log.error({
                provider,
                errorType: error.name,
                status: error.status
            }, 'AI plan generation failed');

            return reply.code(502).send({
                message: 'Unable to generate AI plan. Please try again.'
            });
        }
    });
app.post('/api/ai/save-plan', {
    schema: {
        body: {
            type: 'object',
            required: ['provider', 'plan', 'dailyMinutes'],
            properties: {
                provider: {
                    type: 'string',
                    enum: ['gemini', 'groq']
                },
                dailyMinutes: {
                    type: 'integer',
                    minimum: 5,
                    maximum: 1440
                },
                experience: {
                    type: 'string',
                    maxLength: 500
                },
                challenges: {
                    type: 'string',
                    maxLength: 1000
                },
                plan: {
                    type: 'object',
                    required: [
                        'goal', 'totalDays',
                        'startDate', 'endDate', 'tasks'
                    ],
                    properties: {
                        goal: {
                            type: 'string',
                            minLength: 1,
                            maxLength: 1000
                        },
                        totalDays: {
                            type: 'integer',
                            minimum: 1,
                            maximum: 90
                        },
                        startDate: {
                            type: 'string',
                            format: 'date'
                        },
                        endDate: {
                            type: 'string',
                            format: 'date'
                        },
                        tasks: {
                            type: 'array',
                            minItems: 1,
                            maxItems: 90,
                            items: {
                                type: 'object',
                                required: [
                                    'day', 'title', 'description',
                                    'priority', 'dueDate',
                                    'objectiveId', 'estimatedMinutes'
                                ],
                                properties: {
                                    day: {
                                        type: 'integer',
                                        minimum: 1,
                                        maximum: 90
                                    },
                                    title: {
                                        type: 'string',
                                        minLength: 1,
                                        maxLength: 200
                                    },
                                    description: {
                                        type: 'string'
                                    },
                                    priority: {
                                        type: 'string',
                                        enum: ['HIGH', 'MEDIUM', 'LOW']
                                    },
                                    dueDate: {
                                        type: 'string',
                                        format: 'date'
                                    },
                                    objectiveId: {
                                        type: 'integer',
                                        minimum: 1
                                    },
                                    estimatedMinutes: {
                                        type: 'integer',
                                        minimum: 1,
                                        maximum: 1440
                                    }
                                }
                            }
                        }
                    }
                }
            }
        }
    }
}, async (request, reply) => {

    const {
        provider,
        plan,
        dailyMinutes,
        experience = 'Beginner',
        challenges = 'None'
    } = request.body;

    if (
        !plan.goal.trim() ||
        plan.tasks.length !== plan.totalDays ||
        plan.tasks.some((task, index) =>
            !task.title.trim() ||
            task.estimatedMinutes > dailyMinutes ||
            task.day !== index + 1 ||
            task.objectiveId !== index + 1
        )
    ) {
        return reply.code(400).send({
            message: 'Invalid plan details.'
        });
    }

    const scheduledPlan = assignDeadlines(plan, plan.startDate);

    if (scheduledPlan.endDate !== plan.endDate) {
        return reply.code(400).send({
            message: 'Invalid plan deadline.'
        });
    }

    try {
        const result = await saveGoal(
            request.user.id,
            provider,
            scheduledPlan,
            { dailyMinutes, experience, challenges }
        );

        return reply.code(201).send({
            message: 'Goal and tasks saved successfully.',
            goal: result.goal,
            tasks: result.tasks.map(toTask)
        });

    } catch (error) {
        request.log.error(error);

        return reply.code(500).send({
            message: 'Unable to save the plan.'
        });
    }
});

app.get('/api/ai/goals', async (request, reply) => {
    try {
        const goals = await getGoals(request.user.id);
        return goals;

    } catch (error) {
        request.log.error(error);

        return reply.code(500).send({
            message: 'Unable to retrieve goals.'
        });
    }
});

app.post('/api/ai/goals/:id/reschedule', {
    schema: {
        params: {
            type: 'object',
            required: ['id'],
            properties: {
                id: {
                    type: 'integer',
                    minimum: 1
                }
            }
        },
        body: {
            type: 'object',
            required: [
                'provider',
                'currentDate',
                'deadline',
                'dailyMinutes'
            ],
            properties: {
                provider: {
                    type: 'string',
                    enum: ['gemini', 'groq']
                },
                currentDate: {
                    type: 'string',
                    format: 'date'
                },
                deadline: {
                    type: 'string',
                    format: 'date'
                },
                dailyMinutes: {
                    type: 'integer',
                    minimum: 5,
                    maximum: 1440
                },
                reason: {
                    type: 'string',
                    maxLength: 1000
                }
            }
        }
    }
}, async (request, reply) => {

    const {
        provider,
        currentDate,
        deadline,
        dailyMinutes,
        reason = 'Change in availability'
    } = request.body;

    if (deadline < currentDate) {
        return reply.code(400).send({
            message: 'Deadline cannot be before the current date.'
        });
    }

    try {
        const result = await generateRevisedPlan(
            request.user.id,
            request.params.id,
            provider,
            currentDate,
            deadline,
            dailyMinutes,
            reason
        );

        if (!result) {
            return reply.code(404).send({
                message: 'Goal not found.'
            });
        }

        return result;

    } catch (error) {
        if ([
            'No pending tasks to reschedule.',
            'Duration must be between 1 and 90 days.',
            'Invalid date.'
        ].includes(error.message)) {
            return reply.code(400).send({
                message: error.message
            });
        }

        request.log.error({
            provider,
            errorType: error.name,
            status: error.status
        }, 'Adaptive planning failed');

        return reply.code(502).send({
            message: 'Unable to generate revised plan.'
        });
    }
});

app.delete('/api/ai/goals/:id', {
    schema: {
        params: {
            type: 'object',
            required: ['id'],
            properties: {
                id: { type: 'integer', minimum: 1 }
            }
        }
    }
}, async (request, reply) => {
    try {
        const deleted = await deleteGoal(
            request.user.id,
            request.params.id
        );

        if (!deleted) {
            return reply.code(404).send({
                message: 'Goal not found.'
            });
        }

        return reply.code(204).send();

    } catch (error) {
        request.log.error(error);

        return reply.code(500).send({
            message: 'Unable to delete goal.'
        });
    }
});

app.post('/api/ai/goals/:id/apply-reschedule', {
    schema: {
        params: {
            type: 'object',
            required: ['id'],
            properties: {
                id: { type: 'integer', minimum: 1 }
            }
        },
        body: {
            type: 'object',
            required: ['proposal'],
            properties: {
                proposal: { type: 'object' }
            }
        }
    }
}, async (request, reply) => {
    try {
        const result = await applyRevisedPlan(
            request.user.id,
            request.params.id,
            request.body.proposal
        );

        return reply.code(200).send(result);

    } catch (error) {
        if (error.message === 'Goal not found.') {
            return reply.code(404).send({
                message: error.message
            });
        }

        if (error.message ===
            'Plan has changed. Generate a new proposal.') {
            return reply.code(409).send({
                message: error.message
            });
        }

        if ([
            'Invalid revised proposal.',
            'Invalid proposal ownership.',
            'Revised task title is too long.'
        ].includes(error.message)) {
            return reply.code(400).send({
                message: error.message
            });
        }

        request.log.error(error);

        return reply.code(500).send({
            message: 'Unable to apply revised plan.'
        });
    }
});
}