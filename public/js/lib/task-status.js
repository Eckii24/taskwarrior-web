// Taskwarrior 3.6 gives iterative tasks (iter:) their own status `iterative`; they are open
// like pending ones. Filters use the virtual tag `+PENDING`, which matches both (not waiting ones).

export function isPendingTask(task) {
    return task?.status === 'pending' || task?.status === 'iterative';
}
