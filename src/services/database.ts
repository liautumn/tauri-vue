import { invoke } from "@tauri-apps/api/core";

export interface UserInput {
  id?: number;
  name: string;
  age: number;
  email: string;
}

export interface UserRow {
  id: number;
  name: string;
  age: number;
  email: string;
  createdAt: string;
  updatedAt: string;
}

export interface UserPage {
  rows: UserRow[];
  total: number;
  page: number;
}

export interface UserQuery {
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
