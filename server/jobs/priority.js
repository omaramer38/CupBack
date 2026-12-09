export const JOB_PRIORITY = Object.freeze({ platform_admin: 1, cafe_owner: 5, customer: 10 });

export function priorityForRole(role) {
  return JOB_PRIORITY[role] ?? JOB_PRIORITY.customer;
}
