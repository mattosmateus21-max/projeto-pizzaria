import { initializeApp } from "https://www.gstatic.com/firebasejs/12.17.0/firebase-app.js";
import { getDatabase } from "https://www.gstatic.com/firebasejs/12.17.0/firebase-database.js";

import { firebaseConfig } from './firebase-config.local.js';

const app = initializeApp(firebaseConfig);
let analytics = null;
import("https://www.gstatic.com/firebasejs/12.17.0/firebase-analytics.js")
    .then(async ({ getAnalytics, isSupported }) => {
        if (await isSupported()) analytics = getAnalytics(app);
    })
    .catch(error => {
        console.warn('O Firebase Analytics não está disponível neste navegador:', error);
    });
const db = getDatabase(app);

export { app, analytics, db };