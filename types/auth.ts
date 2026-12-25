export type AppUser = {
  id: string;
  name: string;
  email: string;
  role: "admin" | "staff";
  branch_id: string;
  branch_name: string;
};
