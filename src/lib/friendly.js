/** An error whose words are for people, and can be shown as they are. */
export const friendly = (message) => Object.assign(new Error(message), { friendly: true });
