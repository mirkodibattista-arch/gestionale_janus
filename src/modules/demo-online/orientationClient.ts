// The demo build replaces the public form's transport with this local response.
export const supabase = {
  functions: {
    async invoke() {
      return { error: new Error("Invio disattivato nella demo.") };
    },
  },
};
