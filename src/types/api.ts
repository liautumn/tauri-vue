export interface ApiResponse<T = any> {
  code: number;
  msg: string;
  data: T;
}

export enum ApiCode {
  SUCCESS = 200,
  ERROR = 500,
  UNAUTHORIZED = 401,
}

export interface PageParams {
  pageNum: number;
  pageSize: number;
}

export interface PageResult<T> {
  list: T[];
  total: number;
}

export interface LoginParams {
  username: string;
  password: string;
}

export interface LoginResult {
  token: string;
  name: string;
}

export interface UploadResult {
  url: string;
}
