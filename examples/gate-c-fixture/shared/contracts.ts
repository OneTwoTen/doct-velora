export interface GreetingContract {
  readonly title: string;
  readonly message: string;
}

export function formatGreeting(name: string): GreetingContract {
  return {
    title: `Hello, ${name}`,
    message: `Welcome to Velora Gate C`,
  };
}
