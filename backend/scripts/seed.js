// Umple baza de date cu date de probă. Rulare, din backend: npm run db:seed
import { sequelize } from '../src/db.js';
import { Board, Comment, Membership, Project, Task, TaskHistory, User } from '../src/models.js';
import { hashPassword } from '../src/passwords.js';
 
const PASSWORD = 'parola-demo'; // doar pentru conturile de probă
 
await sequelize.sync(); // creează tabelele, dacă lipsesc
 
if (await User.findOne({ where: { email: 'ana@demo.ro' } })) {
  console.log('Datele de probă există deja, nu am schimbat nimic.');
} else {
  // Tranzacție: se salvează toate datele sau niciuna
  await sequelize.transaction(async (transaction) => {
    const options = { transaction };
    const addUser = async (name) => User.create({
      name, email: `${name.toLowerCase()}@demo.ro`, passwordHash: await hashPassword(PASSWORD),
    }, options);
    const ana = await addUser('Ana');
    const ion = await addUser('Ion');
    const eva = await addUser('Eva');
    await addUser('Dan'); // nu e în niciun proiect: cu el arătăm răspunsul 403
 
    const project = await Project.create(
      { name: 'Aplicație demo', description: 'Proiect cu date de probă' }, options,
    );
    const projectId = project.id;
    await Membership.create({ userId: ana.id, projectId, role: 'manager' }, options);
    await Membership.create({ userId: ion.id, projectId, role: 'member' }, options);
    await Membership.create({ userId: eva.id, projectId, role: 'member' }, options);
 
    const backend = await Board.create({ name: 'Backend', projectId }, options);
    const design = await Board.create({ name: 'Design', projectId }, options);
 
    // path = stările prin care a trecut sarcina, fiecare cu persoana care a mutat-o
    const addTask = async (board, title, assignee, dueDate, path = []) => {
      const task = await Task.create({
        title,
        dueDate,
        boardId: board.id,
        assigneeId: assignee?.id ?? null,
        status: path.at(-1)?.[0] ?? 'TODO',
        version: path.length + 1, // versiunea crește la fiecare schimbare
      }, options);
      let oldValue = 'TODO';
      for (const [newValue, user] of path) {
        await TaskHistory.create(
          { taskId: task.id, userId: user.id, field: 'status', oldValue, newValue }, options,
        );
        oldValue = newValue;
      }
      return task;
    };
 
    // Cel puțin o sarcină în fiecare stare
    await addTask(backend, 'Scrie documentația', null, '2027-02-01');
    await addTask(backend, 'Adaugă filtre', eva, '2027-01-25');
    const login = await addTask(backend, 'Pagina de login', ion, '2027-01-20', [['IN_PROGRESS', ion]]);
    await addTask(backend, 'Validarea datelor', eva, '2027-01-15',
      [['IN_PROGRESS', eva], ['IN_REVIEW', eva]]);
    await addTask(backend, 'Modelele bazei de date', ion, '2027-01-10',
      [['IN_PROGRESS', ion], ['IN_REVIEW', ion], ['DONE', ana]]);
    await addTask(design, 'Alege culorile', eva, null);
 
    await Comment.create({ text: 'Când crezi că e gata?', taskId: login.id, authorId: ana.id }, options);
    await Comment.create({ text: 'Mâine o trimit la verificare.', taskId: login.id, authorId: ion.id }, options);
  });
  console.log(`Gata. Conturi: ana, ion, eva, dan @demo.ro, parola: ${PASSWORD}`);
}
await sequelize.close();
 