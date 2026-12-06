// A small Todoist API v1 client: just what Arete needs to read @habit tasks,
// tick them off, and put the weekly review on your list, where Praxis picks it up.
import type { TodoistHabitTask } from '../shared/todoistHabits.ts'

/** Overridable for tests, like Praxis's TODOIST_BASE. */
const BASE = process.env['ARETE_TODOIST_BASE'] || 'https://api.todoist.com/api/v1'
const TIMEOUT_MS = 20_000

export class TodoistError extends Error {
  constructor(
    readonly status: number,
    message: string
  ) {
    super(message)
  }
}

export interface BookTaskFields {
  content: string
  description: string
  labels: string[]
  due: string | null
  deadline: string | null
}

function bookBody(f: Partial<BookTaskFields>): Record<string, unknown> {
  return {
    ...(f.content !== undefined ? { content: f.content } : {}),
    ...(f.description !== undefined ? { description: f.description } : {}),
    ...(f.labels !== undefined ? { labels: f.labels } : {}),
    ...(f.due !== undefined ? (f.due ? { due_date: f.due } : { due_string: 'no date' }) : {}),
    ...(f.deadline !== undefined ? { deadline_date: f.deadline } : {})
  }
}

export interface TodoistTask {
  id: string
  content: string
  checked?: boolean
  is_deleted?: boolean
  completed_at?: string
}

export class Todoist {
  constructor(private readonly token: string) {}

  private async request<T>(method: string, path: string, body?: unknown): Promise<T> {
    const res = await fetch(BASE + path, {
      method,
      headers: {
        authorization: `Bearer ${this.token}`,
        ...(body ? { 'content-type': 'application/json' } : {})
      },
      body: body ? JSON.stringify(body) : undefined,
      signal: AbortSignal.timeout(TIMEOUT_MS)
    })
    if (!res.ok) {
      const message =
        res.status === 401 || res.status === 403
          ? 'Todoist rejected the token. Check it in Settings.'
          : `Todoist returned an error (${res.status}).`
      throw new TodoistError(res.status, message)
    }
    const text = await res.text()
    return (text ? JSON.parse(text) : null) as T
  }

  /** Follows next_cursor pages. */
  private async all<T>(path: string, limit = 200): Promise<T[]> {
    const out: T[] = []
    let cursor: string | null = null
    for (let page = 0; page < 50; page++) {
      const sep = path.includes('?') ? '&' : '?'
      const data: unknown = await this.request('GET', `${path}${sep}limit=${limit}${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ''}`)
      if (Array.isArray(data)) return [...out, ...data]
      const p = data as { results?: T[]; items?: T[]; next_cursor?: string | null }
      out.push(...(p.results ?? p.items ?? []))
      cursor = p.next_cursor ?? null
      if (!cursor) break
    }
    return out
  }

  /** 0.15: open tasks labelled @arete-menu (the grocery autopilot's weekly menu), with their descriptions. */
  menuTasks(): Promise<{ id: string; content: string; description?: string }[]> {
    return this.all<{ id: string; content: string; description?: string; checked?: boolean; is_deleted?: boolean }>(
      `/tasks/filter?query=${encodeURIComponent('@arete-menu')}`
    ).then((ts) => ts.filter((t) => !t.checked && !t.is_deleted))
  }

  /** 0.36: open tasks labelled @cook-day (the grocery autopilot's cook nights), with their notes and due day. */
  cookTasks(): Promise<{ id: string; content: string; description?: string; due: string | null }[]> {
    return this.all<{ id: string; content: string; description?: string; due?: { date?: string } | null; checked?: boolean; is_deleted?: boolean }>(
      `/tasks/filter?query=${encodeURIComponent('@cook-day')}`
    ).then((ts) =>
      ts
        .filter((t) => !t.checked && !t.is_deleted)
        .map((t) => ({ id: t.id, content: t.content, description: t.description ?? '', due: t.due?.date?.slice(0, 10) ?? null }))
    )
  }

  /** 6.10: every comment on the open @arete-cookbook task(s), oldest first: the cookbook's recipes. */
  async cookbookComments(): Promise<string[]> {
    const tasks = await this.all<{ id: string; checked?: boolean; is_deleted?: boolean }>(
      `/tasks/filter?query=${encodeURIComponent('@arete-cookbook')}`
    )
    const out: string[] = []
    for (const t of tasks.filter((t) => !t.checked && !t.is_deleted)) out.push(...(await this.comments(t.id)))
    return out
  }

  /** 0.19: a task's comments (text only), oldest first. */
  comments(taskId: string): Promise<string[]> {
    return this.all<{ content?: string; is_deleted?: boolean }>(`/comments?task_id=${encodeURIComponent(taskId)}`).then((cs) =>
      cs.filter((c) => !c.is_deleted).map((c) => c.content ?? '')
    )
  }

  /** 0.19: adds a comment to a task (no one is notified: it's your own task). */
  async addComment(taskId: string, content: string): Promise<void> {
    await this.request('POST', '/comments', { task_id: taskId, content })
  }

  /** 0.28: adds a comment and returns its id. */
  async addCommentId(taskId: string, content: string): Promise<string> {
    const c = await this.request<{ id: string }>('POST', '/comments', { task_id: taskId, content })
    return String(c.id)
  }

  /** 0.28: rewrites one of your comments. False when it's gone (deleted in Todoist). */
  async updateComment(id: string, content: string): Promise<boolean> {
    try {
      await this.request('POST', `/comments/${encodeURIComponent(id)}`, { content })
      return true
    } catch (err) {
      if (err instanceof TodoistError && err.status === 404) return false
      throw err
    }
  }

  /** 0.24: a project's id by its name (case ignored), or null. */
  async projectId(name: string): Promise<string | null> {
    const ps = await this.all<{ id: string; name: string; is_archived?: boolean; is_deleted?: boolean }>('/projects')
    return ps.find((p) => !p.is_archived && !p.is_deleted && p.name.trim().toLowerCase() === name.trim().toLowerCase())?.id ?? null
  }

  /** 0.24: a project's open tasks. */
  projectTasks<T extends { id: string }>(projectId: string): Promise<T[]> {
    return this.all<T & { checked?: boolean; is_deleted?: boolean }>(`/tasks?project_id=${encodeURIComponent(projectId)}`).then((ts) =>
      ts.filter((t) => !t.checked && !t.is_deleted)
    )
  }

  /** 0.24: tasks finished in a project since a moment, in Todoist's three-month windows. */
  async completedInProject<T extends { id: string }>(projectId: string, since: Date, now = new Date()): Promise<T[]> {
    const out: T[] = []
    for (let from = since.getTime(); from < now.getTime(); from += 89 * 86_400_000) {
      const until = new Date(Math.min(now.getTime() + 60_000, from + 89 * 86_400_000))
      out.push(...(await this.all<T>(
        `/tasks/completed/by_completion_date?since=${encodeURIComponent(new Date(from).toISOString())}&until=${encodeURIComponent(until.toISOString())}&project_id=${encodeURIComponent(projectId)}`
      )))
    }
    return out
  }

  /** 0.24: open tasks whose name has these words (Todoist's search). */
  search<T extends { id: string }>(words: string): Promise<T[]> {
    return this.all<T & { checked?: boolean; is_deleted?: boolean }>(`/tasks/filter?query=${encodeURIComponent(`search: ${words}`)}`).then((ts) =>
      ts.filter((t) => !t.checked && !t.is_deleted)
    )
  }

  /** 0.25: makes a project (for the reading plan, when there's none yet) and returns its id. */
  async createProject(name: string): Promise<string> {
    const p = await this.request<{ id: string }>('POST', '/projects', { name })
    return p.id
  }

  /** 0.25: a book task in the plan, with its date (when its round starts) and deadline (when to finish it). */
  async createBookTask(projectId: string, f: BookTaskFields): Promise<{ id: string }> {
    return this.request<{ id: string }>('POST', '/tasks', { project_id: projectId, ...bookBody(f) })
  }

  /** 0.25: changes a book task; a null date or deadline clears it. */
  async updateBookTask(id: string, f: Partial<BookTaskFields>): Promise<void> {
    await this.request('POST', `/tasks/${encodeURIComponent(id)}`, bookBody(f))
  }

  /** 0.24: sets a task's labels (the whole list). */
  async setLabels(id: string, labels: string[]): Promise<void> {
    await this.request('POST', `/tasks/${encodeURIComponent(id)}`, { labels })
  }

  /** Open tasks labelled @habit. */
  habitTasks(): Promise<TodoistHabitTask[]> {
    return this.all<TodoistHabitTask & { checked?: boolean; is_deleted?: boolean }>(
      `/tasks/filter?query=${encodeURIComponent('@habit')}`
    ).then((ts) => ts.filter((t) => !t.checked && !t.is_deleted))
  }

  /**
   * Every completion since a moment, recurring tasks included: Todoist's
   * completed list leaves those out, but its activity log has each tick.
   */
  async completions(since: Date): Promise<{ taskId: string; at: string }[]> {
    const events = await this.all<{ object_id?: string; event_date?: string }>(
      `/activities?object_type=item&event_type=completed&date_from=${encodeURIComponent(since.toISOString())}`,
      100
    )
    return events
      .filter((e) => e.object_id && e.event_date)
      .map((e) => ({ taskId: String(e.object_id), at: e.event_date! }))
  }

  createTask(task: {
    content: string
    description?: string
    dueString: string
    durationMinutes?: number
    labels?: string[]
  }): Promise<TodoistTask> {
    return this.request<TodoistTask>('POST', '/tasks', {
      content: task.content,
      description: task.description ?? '',
      due_string: task.dueString,
      ...(task.labels ? { labels: task.labels } : {}),
      ...(task.durationMinutes ? { duration: task.durationMinutes, duration_unit: 'minute' } : {})
    })
  }

  /** 0.27: one open task, or null when it's gone. */
  async task<T extends { id: string }>(id: string): Promise<T | null> {
    try {
      const t = await this.request<T & { checked?: boolean; is_deleted?: boolean }>('GET', `/tasks/${encodeURIComponent(id)}`)
      return t && !t.checked && !t.is_deleted ? t : null
    } catch (err) {
      if (err instanceof TodoistError && err.status === 404) return null
      throw err
    }
  }

  async updateTask(id: string, patch: { dueString?: string; durationMinutes?: number }): Promise<void> {
    await this.request('POST', `/tasks/${encodeURIComponent(id)}`, {
      ...(patch.dueString ? { due_string: patch.dueString } : {}),
      ...(patch.durationMinutes ? { duration: patch.durationMinutes, duration_unit: 'minute' } : {})
    })
  }

  async closeTask(id: string): Promise<void> {
    await this.request('POST', `/tasks/${encodeURIComponent(id)}/close`)
  }

  async deleteTask(id: string): Promise<void> {
    try {
      await this.request('DELETE', `/tasks/${encodeURIComponent(id)}`)
    } catch (err) {
      if (!(err instanceof TodoistError && err.status === 404)) throw err
    }
  }
}
