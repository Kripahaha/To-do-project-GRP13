import { Injectable } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { Observable } from 'rxjs';
import { environment } from '../../environments/environment';

import {
    AIProvider,
    AIPlan,
    GeneratePlanRequest,
    GeneratePlanResponse,
    SavedGoal,
    RescheduleRequest,
    RescheduleResponse
} from '../models/ai-planner.model';

@Injectable({
    providedIn: 'root'
})
export class AiPlannerService {

    private readonly apiUrl = `${environment.apiUrl}/ai`;

    constructor(private http: HttpClient) {}

    // Generate an initial AI plan
    generatePlan(
        request: GeneratePlanRequest
    ): Observable<GeneratePlanResponse> {

        return this.http.post<GeneratePlanResponse>(
            `${this.apiUrl}/generate-plan`,
            request
        );
    }

    // Save an approved initial plan
    savePlan(
        provider: AIProvider,
        plan: AIPlan,
        dailyMinutes: number,
        experience: string,
        challenges: string
    ): Observable<unknown> {

        return this.http.post(
            `${this.apiUrl}/save-plan`,
            {
                provider,
                plan,
                dailyMinutes,
                experience,
                challenges
            }
        );
    }

    // Retrieve saved goals
    getGoals(): Observable<SavedGoal[]> {

        return this.http.get<SavedGoal[]>(
            `${this.apiUrl}/goals`
        );
    }

    // Generate an adaptive revised plan
    reschedule(
        goalId: string,
        request: RescheduleRequest
    ): Observable<RescheduleResponse> {

        return this.http.post<RescheduleResponse>(
            `${this.apiUrl}/goals/${goalId}/reschedule`,
            request
        );
    }

    // Apply an approved revised plan
    applyReschedule(
        goalId: string,
        proposal: RescheduleResponse
    ): Observable<{ message: string; goalId: string }> {

        return this.http.post<{
            message: string;
            goalId: string;
        }>(
            `${this.apiUrl}/goals/${goalId}/apply-reschedule`,
            { proposal }
        );
    }
    // Delete a goal and its associated tasks
deleteGoal(goalId: string): Observable<void> {
    return this.http.delete<void>(
        `${this.apiUrl}/goals/${goalId}`
    );
}
}