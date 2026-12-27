// Mașina de stări: din ce stare în ce stare se poate trece și cine are voie
// 'assignee' = persoana asignată, 'manager' = managerul proiectului
export const TRANSITIONS = {
  TODO: { IN_PROGRESS: ['assignee', 'manager'] },
  IN_PROGRESS: { TODO: ['assignee', 'manager'], IN_REVIEW: ['assignee', 'manager'] },
  IN_REVIEW: { IN_PROGRESS: ['manager'], DONE: ['manager'] },
  DONE: { IN_PROGRESS: ['manager'] }, // redeschidere
};

// Întoarce null dacă tranziția e permisă, altfel codul și mesajul erorii
export function checkTransition(task, to, { userId, role }) {
  const allowed = TRANSITIONS[task.status]?.[to];
  if (!allowed) {
    return { status: 409, error: `Nu se poate trece din ${task.status} în ${to}` };
  }
  const isAllowed = (allowed.includes('manager') && role === 'manager')
    || (allowed.includes('assignee') && task.assigneeId === userId);
  if (!isAllowed) return { status: 403, error: 'Nu ai voie să faci această tranziție' };
  if (to === 'IN_PROGRESS' && !task.assigneeId) {
    return { status: 409, error: 'Sarcina trebuie asignată înainte de a fi începută' };
  }
  return null;
}