<script setup lang="ts">
import { computed, onMounted, reactive, ref } from "vue";
import { useQuasar, type QTableColumn, type QTableProps } from "quasar";
import { useI18n } from "vue-i18n";
import { users, type UserInput, type UserRow } from "../../services/database";
import { desktop, errorMessage } from "../../services/desktop";

const { t, locale, te } = useI18n();
const q = useQuasar();
const rows = ref<UserRow[]>([]);
const search = ref("");
const keyword = ref("");
const loading = ref(false);
const saving = ref(false);
const editor = ref(false);
const input = reactive<UserInput>({ name: "", age: 18, email: "" });
const pagination = ref({ sortBy: "id", descending: true, page: 1, rowsPerPage: 15, rowsNumber: 0 });
const pageSizes = [15, 30, 50, 100];
const pageCount = computed(() => Math.max(1, Math.ceil(pagination.value.rowsNumber / pagination.value.rowsPerPage)));
let listRequest = 0;
const columns = computed<QTableColumn<UserRow>[]>(() => [
  { name: "id", field: "id", label: "ID", align: "left", sortable: true, headerStyle: "width: 80px" },
  { name: "name", field: "name", label: t("personName"), align: "left", headerStyle: "width: 15%" },
  { name: "age", field: "age", label: t("age"), align: "left", headerStyle: "width: 80px" },
  { name: "email", field: "email", label: t("email"), align: "left" },
  { name: "createdAt", field: "createdAt", label: t("createdAt"), align: "left", format: (value: string) => new Date(value).toLocaleString(locale.value) },
  { name: "updatedAt", field: "updatedAt", label: t("updatedAt"), align: "left", format: (value: string) => new Date(value).toLocaleString(locale.value) },
  { name: "actions", field: "id", label: t("actions"), align: "left", headerStyle: "width: 140px" },
]);

function report(error: unknown) {
  const message = errorMessage(error);
  q.notify({ color: "negative", message: te(message) ? t(message) : message });
}

async function load(page = pagination.value) {
  if (!desktop) return;
  const id = ++listRequest;
  loading.value = true;
  try {
    const result = await users.list({ keyword: keyword.value, page: page.page, pageSize: page.rowsPerPage, descending: page.descending });
    if (id !== listRequest) return;
    rows.value = result.rows;
    pagination.value = { ...page, page: result.page, rowsNumber: result.total };
  } catch (error) {
    if (id === listRequest) report(error);
  } finally { if (id === listRequest) loading.value = false; }
}
const requestPage: NonNullable<QTableProps["onRequest"]> = ({ pagination: page }) => {
  void load({ ...page, rowsNumber: pagination.value.rowsNumber });
};

function searchUsers(clear = false) {
  if (clear) search.value = "";
  keyword.value = search.value.trim();
  void load({ ...pagination.value, page: 1 });
}
function edit(row?: UserRow) {
  Object.assign(input, { id: row?.id, name: row?.name ?? "", age: row?.age ?? 18, email: row?.email ?? "" });
  editor.value = true;
}
async function save() {
  if (saving.value) return;
  saving.value = true;
  try {
    await users.save({ id: input.id, name: input.name, age: input.age, email: input.email });
    editor.value = false;
    await load(input.id ? pagination.value : { ...pagination.value, page: 1 });
  } catch (error) { report(error); }
  finally { saving.value = false; }
}
function remove(row: UserRow) {
  q.dialog({ title: t("delete"), message: t("confirmDelete", { name: row.name }), cancel: t("cancel"), ok: t("delete") })
    .onOk(async () => {
      try { await users.delete(row.id); await load(); }
      catch (error) { report(error); }
    });
}
onMounted(() => { void load(); });
</script>

<template>
  <q-page class="app-page">
    <q-card flat bordered class="panel col">
      <q-card-section class="panel-body q-gutter-y-md">
        <div class="row items-center q-col-gutter-sm">
          <q-form class="col row items-center q-col-gutter-sm" @submit="searchUsers()">
            <div class="col" style="max-width: 430px; min-width: 160px">
              <q-input v-model="search" outlined dense :placeholder="t('searchName')" :aria-label="t('searchName')" />
            </div>
            <div><q-btn unelevated no-caps color="primary" type="submit" :label="t('search')" /></div>
            <div><q-btn outline no-caps color="primary" :label="t('clear')" @click="searchUsers(true)" /></div>
          </q-form>
          <div class="row q-gutter-sm">
            <q-btn outline no-caps icon="o_refresh" :label="t('refresh')" @click="load()" />
            <q-btn unelevated no-caps color="primary" icon="o_add" :label="t('add')" :disable="!desktop" @click="edit()" />
          </div>
        </div>
        <q-table v-model:pagination="pagination" flat bordered separator="cell" binary-state-sort hide-pagination row-key="id"
          :columns="columns" :rows="rows" :loading="loading" :rows-per-page-options="pageSizes"
          :no-data-label="desktop ? t('noRows') : t('nativeRequired')" @request="requestPage">
          <template #no-data="{ message }">
            <div class="full-width text-center q-py-md app-muted">{{ message }}</div>
          </template>
          <template #body-cell-actions="props">
            <q-td :props="props" class="q-gutter-x-xs">
              <q-btn dense flat round color="primary" icon="o_edit" :aria-label="t('edit') + ' ' + props.row.name" @click="edit(props.row)" />
              <q-btn dense flat round color="negative" icon="o_delete" :aria-label="t('delete') + ' ' + props.row.name" @click="remove(props.row)" />
            </q-td>
          </template>
        </q-table>
        <div class="row items-center q-gutter-md">
          <span>{{ t('totalRows', { count: pagination.rowsNumber }) }}</span>
          <q-select :model-value="pagination.rowsPerPage" emit-value map-options dense outlined
            :options="pageSizes.map((value) => ({ value, label: t('perPage', { count: value }) }))"
            :aria-label="t('perPage', { count: pagination.rowsPerPage })"
            @update:model-value="(rowsPerPage: number) => load({ ...pagination, page: 1, rowsPerPage })" />
          <q-pagination :model-value="pagination.page" :max="pageCount" :max-pages="6" direction-links
            @update:model-value="(page: number) => load({ ...pagination, page })" />
        </div>
      </q-card-section>
    </q-card>
    <q-dialog v-model="editor" :persistent="saving">
      <q-card class="panel" style="width: 460px; max-width: 92vw">
        <q-form @submit="save">
          <q-card-section class="panel-heading">{{ t(input.id ? 'edit' : 'add') }}</q-card-section>
          <q-card-section class="q-gutter-y-sm">
            <q-input v-model="input.name" outlined dense maxlength="100" :label="t('personName')"
              :rules="[(value: string) => !!value.trim() || t('required')]" autofocus />
            <q-input v-model.number="input.age" outlined dense type="number" min="0" max="150" :label="t('age')"
              :rules="[(value: number) => Number.isInteger(value) && value >= 0 && value <= 150 || t('invalid_user')]" />
            <q-input v-model="input.email" outlined dense type="email" maxlength="254" :label="t('email')"
              :rules="[(value: string) => !!value.trim() || t('required')]" />
          </q-card-section>
          <q-card-actions align="right">
            <q-btn flat no-caps :label="t('cancel')" :disable="saving" v-close-popup />
            <q-btn unelevated no-caps color="primary" :label="t('save')" type="submit" :loading="saving" />
          </q-card-actions>
        </q-form>
      </q-card>
    </q-dialog>
  </q-page>
</template>

