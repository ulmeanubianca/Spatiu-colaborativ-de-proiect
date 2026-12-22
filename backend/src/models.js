import { DataTypes } from 'sequelize';
import { sequelize } from './db.js';

export const ROLES = ['manager', 'member'];
export const STATUSES = ['TODO', 'IN_PROGRESS', 'IN_REVIEW', 'DONE'];

// Scurtături pentru câmpurile obligatorii
const text = () => ({ type: DataTypes.STRING, allowNull: false, validate: { notEmpty: true } });

export const User = sequelize.define('User', {
  name: text(),
  email: { ...text(), unique: true, validate: { isEmail: true } },
  passwordHash: text(), // niciodată parola în clar
});

export const Project = sequelize.define('Project', {
  name: text(),
  description: DataTypes.TEXT,
});

export const Membership = sequelize.define('Membership', {
  role: { ...text(), defaultValue: 'member', validate: { isIn: [ROLES] } },
}, {
  // un utilizator apare o singură dată într-un proiect
  indexes: [{ unique: true, fields: ['userId', 'projectId'] }],
});

export const Board = sequelize.define('Board', {
  name: text(),
});

export const Task = sequelize.define('Task', {
  title: text(),
  description: DataTypes.TEXT,
  status: { ...text(), defaultValue: 'TODO', validate: { isIn: [STATUSES] } },
  dueDate: DataTypes.DATEONLY,
  version: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 1 },
});

export const Comment = sequelize.define('Comment', {
  text: { type: DataTypes.TEXT, allowNull: false, validate: { notEmpty: true } },
});

export const TaskHistory = sequelize.define('TaskHistory', {
  field: text(),
  oldValue: DataTypes.TEXT,
  newValue: DataTypes.TEXT,
}, { updatedAt: false }); // istoricul nu se modifică

// Relații: hasMany = "are mai multe", belongsTo = "aparține de"
function oneToMany(parent, child, foreignKey, required = true) {
  const options = {
    foreignKey: { name: foreignKey, allowNull: !required },
    onDelete: required ? 'CASCADE' : 'SET NULL',
  };
  parent.hasMany(child, options);
  child.belongsTo(parent, { ...options, as: foreignKey.replace('Id', '') });
}

oneToMany(User, Membership, 'userId');
oneToMany(Project, Membership, 'projectId');
oneToMany(Project, Board, 'projectId');
oneToMany(Board, Task, 'boardId');
oneToMany(User, Task, 'assigneeId', false); // o sarcină poate fi neasignată
oneToMany(Task, Comment, 'taskId');
oneToMany(User, Comment, 'authorId');
oneToMany(Task, TaskHistory, 'taskId');
oneToMany(User, TaskHistory, 'userId');
