import request from "../utils/request";
import type { LoginParams, LoginResult, PageParams, PageResult, UploadResult } from "../types/api";
import type { UserInfo, UserListItem } from "../types/user";

export function login(data: LoginParams) {
  return request<LoginResult>({
    url: "/login",
    method: "post",
    data,
  });
}

export function getUserInfo() {
  return request<UserInfo>({
    url: "/user/info",
    method: "get",
  });
}

export function updateUserInfo(data: UserInfo) {
  return request<void>({
    url: "/user/update",
    method: "put",
    data,
  });
}

export function getUserList(params: PageParams) {
  return request<PageResult<UserListItem>>({
    url: "/user/list",
    method: "get",
    params,
  });
}

export function getUserDetail(id: number) {
  return request<UserInfo>({
    url: `/user/${id}`,
    method: "get",
  });
}

export function deleteUser(id: number) {
  return request<void>({
    url: `/user/${id}`,
    method: "delete",
  });
}

export function uploadFile(file: File) {
  const formData = new FormData();
  formData.append("file", file);

  return request<UploadResult>({
    url: "/upload",
    method: "post",
    data: formData,
    headers: {
      "Content-Type": "multipart/form-data",
    },
  });
}
