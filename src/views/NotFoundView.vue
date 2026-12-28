<script setup lang="ts">
import { useI18n } from "vue-i18n";
const { t } = useI18n();
</script>

<template>
  <q-page class="flex flex-center">
    <div class="text-center">
      <h1 class="text-h5">{{ t('notFound') }}</h1>
      <q-btn unelevated no-caps color="primary" to="/" :label="t('goHome')" />
    </div>
  </q-page>
</template>
