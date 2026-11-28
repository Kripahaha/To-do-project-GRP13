CREATE TABLE goals (
    id SERIAL PRIMARY KEY,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    goal TEXT NOT NULL,
    provider VARCHAR(10) NOT NULL CHECK (provider IN ('gemini', 'groq')),
    experience TEXT NOT NULL DEFAULT 'Beginner',
    challenges TEXT NOT NULL DEFAULT 'None',
    start_date DATE NOT NULL,
    deadline DATE NOT NULL,
    daily_minutes INTEGER NOT NULL CHECK (daily_minutes BETWEEN 5 AND 1440),
    created_at TIMESTAMP DEFAULT NOW(),
    updated_at TIMESTAMP,
    CHECK (deadline >= start_date)
);

ALTER TABLE tasks
ADD COLUMN goal_id INTEGER REFERENCES goals(id) ON DELETE CASCADE,
ADD COLUMN objective_id INTEGER CHECK (objective_id > 0),
ADD COLUMN estimated_minutes INTEGER CHECK (estimated_minutes BETWEEN 1 AND 1440);

CREATE INDEX idx_goals_user_id ON goals(user_id);
CREATE INDEX idx_tasks_goal_id ON tasks(goal_id);