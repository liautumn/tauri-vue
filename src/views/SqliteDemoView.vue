<script setup lang="ts">
import { computed, onMounted, reactive, ref } from "vue";
import { useI18n } from "vue-i18n";
import { ElMessage } from "element-plus";
import { Plus, Refresh } from "@element-plus/icons-vue";
import { users as usersApi, type UserRow } from "../services/database";
import { desktop, errorMessage } from "../services/desktop";
import { createLogger } from "../utils/logger";

defineOptions({ name: "sqlite-demo" });

const log = createLogger("sqlite-demo");
const { t, te } = useI18n();

const loading = ref(false);
const users = ref<UserRow[]>([]);
const keyword = ref("");
const editorVisible = ref(false);
const saving = ref(false);
const form = reactive({
  id: undefined as number | undefined,
  name: "",
  age: 18,
  email: "",
});
const pagination = ref({
  page: 1,
  rowsPerPage: 15,
  rowsNumber: 0,
});

const isEditMode = computed(() => Number.isInteger(form.id));

const showError = (error: unknown) => {
  const message = errorMessage(error);
  const key = `demos.sqlite.errors.${message}`;
  ElMessage.error(te(key) ? t(key) : message);
  log.warn("SQLite operation failed", { error: message });
};

const showSuccess = (message: string) => {
  ElMessage.success(message);
};

const resetForm = () => {
  form.id = undefined;
  form.name = "";
  form.age = 18;
  form.email = "";
};

const normalizeForm = () => {
  const name = form.name.trim();
  const email = form.email.trim();
  const age = Number(form.age);

  if (!name) throw new Error(t("demos.sqlite.validation.nameRequired"));
  if (!email) throw new Error(t("demos.sqlite.validation.emailRequired"));
  if (!Number.isFinite(age) || age < 0) throw new Error(t("demos.sqlite.validation.ageInvalid"));

  return {
    name,
    email,
    age,
  };
};

const loadUsers = async () => {
  if (!desktop) return;
  loading.value = true;

  try {
    const pageResult = await usersApi.list({
      keyword: keyword.value,
      page: pagination.value.page,
      pageSize: pagination.value.rowsPerPage,
      descending: true,
    });
    users.value = pageResult.rows;
    pagination.value = {
      page: pageResult.page,
      rowsPerPage: pagination.value.rowsPerPage,
      rowsNumber: pageResult.total,
    };
    log.debug("Users loaded", { page: pageResult.page, total: pageResult.total });
  } catch (error) {
    showError(error);
  } finally {
    loading.value = false;
  }
};

const handleSearch = async () => {
  pagination.value.page = 1;
  await loadUsers();
};

const handleResetSearch = async () => {
  keyword.value = "";
  pagination.value.page = 1;
  await loadUsers();
};

const handlePageChange = async (page: number) => {
  pagination.value.page = page;
  await loadUsers();
};

const handlePageSizeChange = async (pageSize: number) => {
  pagination.value.page = 1;
  pagination.value.rowsPerPage = pageSize;
  await loadUsers();
};

const handleCreate = () => {
  resetForm();
  editorVisible.value = true;
};

const handleSubmit = async () => {
  if (saving.value) return;

  try {
    const payload = normalizeForm();
    const editing = isEditMode.value;
    saving.value = true;

    if (form.id !== undefined) {
      await usersApi.save({ id: form.id, ...payload });
    } else {
      await usersApi.save(payload);
    }

    editorVisible.value = false;
    log.info(editing ? "User updated" : "User created", { id: form.id ?? null, name: payload.name });
    showSuccess(editing ? t("demos.sqlite.messages.updateSuccess") : t("demos.sqlite.messages.createSuccess"));
    if (!editing) pagination.value.page = 1;
    await loadUsers();
  } catch (error) {
    showError(error);
  } finally {
    saving.value = false;
  }
};

const handleDelete = async (row: UserRow) => {
  try {
    await usersApi.delete(row.id);
    if (form.id === row.id) {
      resetForm();
    }

    log.info("User deleted", { id: row.id, name: row.name });
    await loadUsers();
    showSuccess(t("demos.sqlite.messages.deleteSuccess"));
  } catch (error) {
    showError(error);
  }
};

const handleEdit = async (id: number) => {
  const user = users.value.find((item) => item.id === id);
  if (!user) {
    showError(new Error(t("demos.sqlite.errors.editNotFound")));
    return;
  }

  form.id = user.id;
  form.name = user.name;
  form.age = user.age;
  form.email = user.email;
  editorVisible.value = true;
  log.info("User edit opened", { id });
};

onMounted(async () => {
  if (!desktop) return;
  await loadUsers();
});
</script>

<template>
  <div class="workspace-page">
    <el-card shadow="never" class="panel">
      <div class="panel-section">
        <div class="toolbar">
          <div class="search-row">
            <el-input
              v-model="keyword"
              clearable
              :placeholder="t('demos.sqlite.search.placeholder')"
              @keyup.enter="handleSearch"
            />
            <el-button type="primary" @click="handleSearch">{{ t('demos.sqlite.search.search') }}</el-button>
            <el-button type="primary" plain @click="handleResetSearch">{{ t('demos.sqlite.search.clear') }}</el-button>
          </div>
          <div class="actions">
            <el-button :icon="Refresh" @click="loadUsers">{{ t('demos.sqlite.actions.refresh') }}</el-button>
            <el-button type="primary" :icon="Plus" @click="handleCreate">{{ t('demos.sqlite.actions.create') }}</el-button>
          </div>
        </div>

        <el-table v-loading="loading" :data="users" border stripe class="table">
          <el-table-column prop="id" label="ID" width="80" sortable />
          <el-table-column prop="name" :label="t('demos.sqlite.table.name')" min-width="120" />
          <el-table-column prop="age" :label="t('demos.sqlite.table.age')" width="80" />
          <el-table-column prop="email" :label="t('demos.sqlite.table.email')" min-width="180" />
          <el-table-column prop="createdAt" :label="t('demos.sqlite.table.createdAt')" min-width="180" />
          <el-table-column prop="updatedAt" :label="t('demos.sqlite.table.updatedAt')" min-width="180" />
          <el-table-column :label="t('demos.sqlite.table.actions')" width="140" fixed="right">
            <template #default="props">
              <div class="row-actions">
                <el-button
                  size="small"
                  type="primary"
                  link
                  @click="handleEdit(props.row.id)"
                >
                  {{ t('demos.sqlite.table.edit') }}
                </el-button>
                <el-popconfirm :title="t('demos.sqlite.table.deleteConfirm')" @confirm="handleDelete(props.row)">
                  <template #reference><el-button
                  size="small"
                  type="danger"
                  link
                >
                  {{ t('demos.sqlite.table.delete') }}
                  </el-button></template>
                </el-popconfirm>
              </div>
            </template>
          </el-table-column>
        </el-table>
        <el-pagination
          v-model:current-page="pagination.page"
          v-model:page-size="pagination.rowsPerPage"
          :page-sizes="[5, 10, 15, 20, 50]"
          :total="pagination.rowsNumber"
          layout="total, sizes, prev, pager, next"
          background
          @current-change="handlePageChange"
          @size-change="handlePageSizeChange"
        />
      </div>
    </el-card>

    <el-dialog
      v-model="editorVisible"
      append-to-body
      destroy-on-close
      align-center
      :title="isEditMode ? t('demos.sqlite.dialog.editTitle') : t('demos.sqlite.dialog.createTitle')"
      width="min(480px, calc(100vw - 32px))"
      :close-on-click-modal="false"
      :close-on-press-escape="!saving"
      :show-close="!saving"
    >
      <el-form
        id="sqlite-user-form"
        label-position="top"
        :disabled="saving"
        class="editor-form"
        @submit.prevent="handleSubmit"
      >
        <el-form-item :label="t('demos.sqlite.form.name')">
          <el-input v-model="form.name" :placeholder="t('demos.sqlite.form.namePlaceholder')" />
        </el-form-item>
        <el-form-item :label="t('demos.sqlite.form.age')">
          <el-input-number v-model="form.age" :min="0" :placeholder="t('demos.sqlite.form.agePlaceholder')" controls-position="right" />
        </el-form-item>
        <el-form-item :label="t('demos.sqlite.form.email')">
          <el-input v-model="form.email" :placeholder="t('demos.sqlite.form.emailPlaceholder')" />
        </el-form-item>
      </el-form>
      <template #footer>
        <el-button :disabled="saving" @click="editorVisible = false">{{ t('demos.sqlite.dialog.cancel') }}</el-button>
        <el-button type="primary" native-type="submit" form="sqlite-user-form" :loading="saving">
          {{ isEditMode ? t('demos.sqlite.dialog.save') : t('demos.sqlite.dialog.create') }}
        </el-button>
      </template>
    </el-dialog>
  </div>
</template>

<style scoped>
.panel {
  background: var(--app-surface);
  border-color: var(--app-border);
  border-radius: var(--el-border-radius-base);
  display: flex;
  flex: 1;
  flex-direction: column;
  min-width: 0;
}

.panel :deep(.el-card__body) {
  display: flex;
  flex: 1;
  flex-direction: column;
}

.panel-section {
  display: flex;
  flex: 1;
  flex-direction: column;
  gap: 16px;
}

.toolbar {
  align-items: center;
  display: flex;
  flex-wrap: wrap;
  gap: 12px;
  justify-content: space-between;
}

.editor-form .el-input-number {
  width: 100%;
}

.search-row {
  align-items: center;
  display: grid;
  flex: 1;
  gap: 10px;
  grid-template-columns: minmax(0, 1fr) auto auto;
  max-width: 560px;
}

.actions {
  display: flex;
  flex-wrap: wrap;
  gap: 10px;
}

.actions > .el-button + .el-button {
  margin-left: 0;
}

.table {
  background: transparent;
}

.row-actions {
  display: flex;
  gap: 4px;
}

:deep(.el-pagination) {
  flex-wrap: wrap;
  gap: 8px;
}

@media (max-width: 640px) {
  .search-row {
    display: flex;
    flex-wrap: wrap;
  }

  .search-row > .el-input {
    flex: 1 1 200px;
  }
}
</style>
