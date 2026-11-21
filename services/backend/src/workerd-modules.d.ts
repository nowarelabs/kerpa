// workerd injects these as `text` modules (see workerd.capnp) and Vite leaves
// the imports external. Declare them so TypeScript resolves the imports.
declare module "client.js" {
  const content: string;
  export default content;
}

declare module "index.html" {
  const content: string;
  export default content;
}

declare module "tailwind.css" {
  const content: string;
  export default content;
}
