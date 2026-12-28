import { invoke } from "@tauri-apps/api/core";

export interface UserInput {
  id?: number;
  name: string;
  age: number;
  email: string;
}
export interface UserRow extends UserInput {
  id: number;
  createdAt: string;
  updatedAt: string;
}
interface UserPage {
  rows: UserRow[];
  total: number;
  page: number;
}
interface UserQuery {
  keyword: string;
  page: number;
  pageSize: number;
  descending: boolean;
}

export const users = {
  list: (query: UserQuery) => invoke<UserPage>("sqlite_users", { query }),
  save: (input: UserInput) => invoke<void>("sqlite_save", { input }),
  delete: (id: number) => invoke<void>("sqlite_delete", { id }),
};
