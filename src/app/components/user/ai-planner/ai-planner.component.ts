import { Component, OnInit, inject, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { Dialog } from 'primeng/dialog';
import { Toast } from 'primeng/toast';
import { MessageService } from 'primeng/api';
import { finalize } from 'rxjs';

import { AiPlannerService } from '../../../services/ai-planner.service';
import { TaskService } from '../../../services/task.service';
import { ThemeService } from '../../../services/theme.service';

import {
    GeneratePlanRequest,
    GeneratePlanResponse,
    SavedGoal,
    RescheduleRequest,
    RescheduleResponse
} from '../../../models/ai-planner.model';

@Component({
    selector: 'app-ai-planner',
    standalone: true,
    imports: [
        CommonModule,
        FormsModule,
        RouterLink,
        Dialog,
        Toast
    ],
    providers: [MessageService],
    templateUrl: './ai-planner.component.html',
    styleUrl: './ai-planner.component.css'
})
export class AiPlannerComponent implements OnInit {

    private aiService = inject(AiPlannerService);
    private taskService = inject(TaskService);
    private messageService = inject(MessageService);

    public themeService = inject(ThemeService);

    loading = signal(false);
    error = signal('');
    success = signal('');

    goals = signal<SavedGoal[]>([]);
    generatedPlan = signal<GeneratePlanResponse | null>(null);
    revisedProposal = signal<RescheduleResponse | null>(null);
    selectedGoal = signal<SavedGoal | null>(null);
    goalToDelete = signal<SavedGoal | null>(null);

    private generatedRequest: GeneratePlanRequest | null = null;

    form: GeneratePlanRequest = {
        provider: 'gemini',
        goal: '',
        totalDays: 7,
        dailyMinutes: 30,
        experience: 'Beginner',
        challenges: '',
        startDate: this.today()
    };

    rescheduleForm: RescheduleRequest = {
        provider: 'gemini',
        currentDate: this.today(),
        deadline: '',
        dailyMinutes: 30,
        reason: ''
    };

    ngOnInit(): void {
        this.loadGoals();
    }

    today(): string {
        const date = new Date();

        const year = date.getFullYear();
        const month = String(date.getMonth() + 1)
            .padStart(2, '0');
        const day = String(date.getDate())
            .padStart(2, '0');

        return `${year}-${month}-${day}`;
    }

    clearMessages(): void {
        this.error.set('');
        this.success.set('');
    }

    private showSuccess(message: string): void {
        this.messageService.add({
            severity: 'success',
            summary: 'Success',
            detail: message,
            life: 4000
        });
    }

    loadGoals(): void {
        this.aiService.getGoals().subscribe({
            next: goals => this.goals.set(goals),
            error: err => this.error.set(
                err.error?.message || 'Unable to load goals.'
            )
        });
    }

    generatePlan(): void {
        if (this.loading()) return;

        this.clearMessages();

        if (!this.form.goal.trim()) {
            this.error.set('Please enter your goal.');
            return;
        }

        this.generatedPlan.set(null);
        this.generatedRequest = null;
        this.loading.set(true);

        const request = { ...this.form };

        this.aiService.generatePlan(request)
            .pipe(finalize(() => this.loading.set(false)))
            .subscribe({
                next: response => {
                    this.generatedRequest = request;
                    this.generatedPlan.set(response);
                },
                error: err => this.error.set(
                    err.error?.message || 'Unable to generate plan.'
                )
            });
    }

    cancelGeneratedPlan(): void {
        if (this.loading()) return;

        this.generatedPlan.set(null);
        this.generatedRequest = null;
        this.clearMessages();
    }

    savePlan(): void {
        const result = this.generatedPlan();
        const request = this.generatedRequest;

        if (!result || !request || this.loading()) return;

        this.clearMessages();
        this.loading.set(true);

        this.aiService.savePlan(
            result.provider,
            result.plan,
            request.dailyMinutes,
            request.experience,
            request.challenges || 'None'
        )
            .pipe(finalize(() => this.loading.set(false)))
            .subscribe({
                next: () => {
                    this.generatedPlan.set(null);
                    this.generatedRequest = null;

                    this.showSuccess(
                        'Goal and tasks saved successfully.'
                    );

                    this.loadGoals();
                    this.refreshTasks();
                },
                error: err => this.error.set(
                    err.error?.message || 'Unable to save plan.'
                )
            });
    }

    openReschedule(goal: SavedGoal): void {
        if (this.loading()) return;

        this.clearMessages();
        this.selectedGoal.set(goal);
        this.revisedProposal.set(null);

        this.rescheduleForm = {
            provider: goal.provider,
            currentDate: this.today(),
            deadline: goal.deadline,
            dailyMinutes: goal.dailyMinutes,
            reason: ''
        };
    }

    generateReschedule(): void {
        const goal = this.selectedGoal();

        if (!goal || this.loading()) return;

        this.clearMessages();
        this.revisedProposal.set(null);
        this.loading.set(true);

        this.aiService.reschedule(
            goal.id,
            { ...this.rescheduleForm }
        )
            .pipe(finalize(() => this.loading.set(false)))
            .subscribe({
                next: response => {
                    this.revisedProposal.set(response);
                },
                error: err => this.error.set(
                    err.error?.message ||
                    'Unable to generate revised plan.'
                )
            });
    }

    applyReschedule(): void {
        const goal = this.selectedGoal();
        const proposal = this.revisedProposal();

        if (
            !goal ||
            !proposal ||
            proposal.status !== 'SUCCESS' ||
            this.loading()
        ) return;

        this.clearMessages();
        this.loading.set(true);

        this.aiService.applyReschedule(goal.id, proposal)
            .pipe(finalize(() => this.loading.set(false)))
            .subscribe({
                next: response => {
                    this.selectedGoal.set(null);
                    this.revisedProposal.set(null);

                    this.showSuccess(response.message);

                    this.loadGoals();
                    this.refreshTasks();
                },
                error: err => this.error.set(
                    err.error?.message ||
                    'Unable to apply revised plan.'
                )
            });
    }

    cancelReschedule(): void {
        if (this.loading()) return;

        this.selectedGoal.set(null);
        this.revisedProposal.set(null);
    }
openDeleteGoal(goal: SavedGoal): void {
    if (this.loading()) return;

    this.clearMessages();
    this.goalToDelete.set(goal);
}

cancelDeleteGoal(): void {
    if (this.loading()) return;

    this.goalToDelete.set(null);
    this.clearMessages();
}

confirmDeleteGoal(): void {
    const goal = this.goalToDelete();

    if (!goal || this.loading()) return;

    this.clearMessages();
    this.loading.set(true);

    this.aiService.deleteGoal(goal.id)
        .pipe(finalize(() => this.loading.set(false)))
        .subscribe({
            next: () => {
                this.goalToDelete.set(null);

                this.goals.update(goals =>
                    goals.filter(item => item.id !== goal.id)
                );

                this.showSuccess(
                    'Goal and associated tasks deleted successfully.'
                );

                this.loadGoals();
                this.refreshTasks();
            },
            error: err => this.error.set(
                err.error?.message || 'Unable to delete goal.'
            )
        });
}
    private refreshTasks(): void {
        this.taskService.getTasks().subscribe({
            error: () => this.error.set(
                'Changes saved, but dashboard refresh failed.'
            )
        });
    }
}