/** Time is injected into expiry and validation logic; only this module reads the system clock. */
export type Clock = () => Date;

export const systemClock: Clock = () => new Date();
