const SUPABASE_URL = "https://zfvaylgvhgmwmlpiwjzw.supabase.co";
const SUPABASE_ANON_KEY = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InpmdmF5bGd2aGdtd21scGl3anp3Iiwicm9sZSI6ImFub24iLCJpYXQiOjE3ODgyMjA1NjAsImV4cCI6MjEwMzc5NjU2MH0.zgMhQjPedNkf4ZZlLnEY2jwAjQttYcQb5XGdYcAnXUo';

let supabaseClient = null;

function getSupabase() {
  if (supabaseClient) return supabaseClient;

  if (window.supabase && typeof window.supabase.createClient === 'function') {
    supabaseClient = window.supabase.createClient(SUPABASE_URL, SUPABASE_ANON_KEY);
    return supabaseClient;
  }

  console.error("Supabase library not loaded yet. Check script tags in index.html.");
  return null;
}

function getSupabaseOAuthRedirectUrl() {
    
    
    
    if (typeof window !== 'undefined' && window.location && window.location.origin) {
        return window.location.origin + '/';
    }
    return 'http://127.0.0.1:8787/';
}

function initSupabase() {
    if (!window.supabase || typeof window.supabase.createClient !== 'function') {
        console.warn('[Supabase] Library not loaded yet, retrying...');
        setTimeout(initSupabase, 200);
        return;
    }
    try {
        const client = getSupabase();
        if (!client) throw new Error('Failed to create Supabase client');
        console.log('[Supabase] Client initialized successfully');
        
        ["google-signin-btn", "discord-signin-btn"].forEach((id) => {
            const btn = document.getElementById(id);
            if (btn) {
                btn.removeAttribute("disabled");
                btn.style.opacity = "1";
                btn.style.pointerEvents = "auto";
            }
        });
        setupAuthStateListener();
    } catch (e) {
        console.error('[Supabase] Failed to initialize:', e);
    }
}

function setupAuthStateListener() {
    if (!supabaseClient) {
        console.error('[Auth] Supabase not ready for auth listener');
        return;
    }
    
    supabaseClient.auth.onAuthStateChange(async (event, session) => {
        console.log('[Auth] Auth State Change:', event, session ? 'Session present' : 'No session');

        if (event === 'TOKEN_REFRESHED') {
            
            return;
        }

        if ((event === 'SIGNED_IN' || event === 'INITIAL_SESSION') && session) {
            
            if (_authProfileHydrated && _authHydratedUserId === session.user.id) {
                console.log('[Auth] Already hydrated for this user, skip profile reload on focus');
                currentUser = session.user.id;
                return;
            }
            currentUser = session.user.id;
            try {
                let { data: profileData, error: fetchError } = await supabaseClient
                    .from('profiles')
                    .select('app_data')
                    .eq('id', session.user.id)
                    .single();

                if (fetchError && fetchError.code === 'PGRST116') {
                    console.log('[Auth] No existing profile found, creating one...');
                    const defaultAppData = getDefaultAppData();
                    const { error: insertError } = await supabaseClient
                        .from('profiles')
                        .insert([
                            {
                                id: session.user.id,
                                email: session.user.email,
                                app_data: defaultAppData
                            }
                        ]);

                    if (insertError) {
                        console.error('[Auth] Error creating new profile:', insertError.message);
                        showToast(`Error creating profile: ${insertError.message}`, 'error');
                    } else {
                        console.log('[Auth] New user profile created.');
                        _remoteReady = true;
                        applyProfileData(defaultAppData);
                        _authProfileHydrated = true;
                        _authHydratedUserId = session.user.id;
                        finishAuth();
                        hideAuthScreen();
                        showToast(`Welcome, ${session.user.email || 'user'}! Your data is now synced.`, 'success');
                    }
                } else if (fetchError) {
                    console.error('[Auth] Error fetching profile:', fetchError.message);
                    if (isNetworkErrorLike(fetchError) || !navigator.onLine) {
                        
                        try { tryOfflineCloudProfile(true); } catch (e) {}
                    } else {
                        showToast(`Error loading profile: ${fetchError.message}`, 'error');
                    }
                } else if (profileData) {
                    _remoteReady = true;
                    applyProfileData(profileData.app_data);
                    console.log('[Auth] User profile loaded.');
                    _authProfileHydrated = true;
                    _authHydratedUserId = session.user.id;
                    finishAuth();
                    hideAuthScreen();
                    showWelcomeBack();
                }
            } catch (err) {
                console.error('[Auth] Unexpected error fetching profile:', err);
                if (isNetworkErrorLike(err) || !navigator.onLine) {
                    try { tryOfflineCloudProfile(true); } catch (e) {}
                } else {
                    showToast('An unexpected error occurred while loading your data.', 'error');
                }
            }
        } else if (event === 'SIGNED_IN') {
            
        } else if (event === 'SIGNED_OUT') {
            _authProfileHydrated = false;
            _authHydratedUserId = null;
            
            if (isLocalProfile && typeof isLocalProfile === 'function' && isLocalProfile()) {
                console.log('[Auth] Ignoring Supabase SIGNED_OUT, local offline session active');
                return;
            }
            
            try {
                const local = JSON.parse(localStorage.getItem(AUTH_SESSION_KEY) || 'null');
                if (local && local.username && local.cloud === false) {
                    currentUser = local.username;
                    console.log('[Auth] Supabase signed out, keeping local session:', local.username);
                    return;
                }
            } catch (e) {}
            currentUser = null;
            showAuthScreen();
        } else if (!session) {
            
            try {
                const local = JSON.parse(localStorage.getItem(AUTH_SESSION_KEY) || 'null');
                if (local && local.username) {
                    console.log('[Auth] No Supabase session; local session present, not showing auth gate');
                    return;
                }
            } catch (e) {}
        }
    });
}

initSupabase();

async function supabaseSignInWithProvider(provider) {
    provider = String(provider || "").toLowerCase();
    if (provider !== "google" && provider !== "discord") {
        showToast("Unknown sign-in provider", "error");
        return;
    }
    const label = provider === "discord" ? "Discord" : "Google";

    if (!supabaseClient) {
        supabaseClient = getSupabase();
    }
    if (!supabaseClient) {
        showToast("Loading authentication... please wait", "info");
        setTimeout(() => supabaseSignInWithProvider(provider), 500);
        return;
    }

    try {
        showToast("Opening " + label + " sign-in…", "info");
        const redirectTo = getSupabaseOAuthRedirectUrl();
        const options = {
            redirectTo,
            flowType: "pkce",
            skipBrowserRedirect: false
        };
        if (provider === "google") {
            options.queryParams = {
                access_type: "offline",
                prompt: "select_account"
            };
        }
        
        const { data, error } = await supabaseClient.auth.signInWithOAuth({
            provider,
            options
        });
        if (error) {
            console.error("[Auth] " + label + " sign-in error:", error);
            showToast(label + " sign-in failed: " + error.message, "error");
        } else {
            console.log("[Auth] " + label + " sign-in initiated", data);
        }
    } catch (err) {
        console.error("[Auth] Unexpected error during " + label + " sign-in:", err);
        showToast("Authentication error: " + (err && err.message ? err.message : err), "error");
    }
}

async function supabaseSignInWithGoogle() {
    return supabaseSignInWithProvider("google");
}

async function supabaseSignInWithDiscord() {
    return supabaseSignInWithProvider("discord");
}
window.supabaseSignInWithGoogle = supabaseSignInWithGoogle;
window.supabaseSignInWithDiscord = supabaseSignInWithDiscord;

async function supabaseSignOut() {
    try {
        const { error } = await supabaseClient.auth.signOut();
        if (error) {
            console.error('Error signing out:', error.message);
            showToast(`Sign out failed: ${error.message}`, 'error');
            return;
        }
        
        currentUser = null;
        try { clearLocalAppSettingsCache(); } catch (e) {}
        
        data = getDefaultAppData();
        showAuthScreen();
        const chip = document.getElementById("profile-chip");
        if (chip) chip.classList.add("hidden");
        showToast("Logged out successfully", "info");

        
        location.reload();
    } catch (err) {
        console.error('Unexpected error during sign-out:', err);
        showToast('An unexpected error occurred during sign-out.', 'error');
    }
}

function getDefaultAppData() {
    return {
        appSettings: null,
        schedules: {},
        notes: {},
        presets: {},
        builtInPresetsRemoved: true,
        currentDay: getTodayIndex(),
        appliedRoutine: "Custom",
        lastResetWeek: getWeekIdentifier(),
        notificationsEnabled: true,
        theme: { color: "#6c5ce7", hover: "#5b4cc4", alpha: "rgba(108, 92, 231, 0.25)" },
        xp: 0,
        streak: 0,
        lastCompletedDate: null,
        totalTasksCompleted: 0,
        todos: [],
        calendarEvents: [],
        dismissedMissedEvents: [],
        missedEventAnswers: {},
        focusLog: {},
        questStats: {}, recurringRoutine: null,
        todoSlotBonus: 0,
        customRankTitle: "",
        profileFlair: "",
        themeAliases: {},
        rewardsUnlocked: [],
        preferredChime: "default",
        sfxEnabled: true,
        levelUpSoundEnabled: true,
        confettiEnabled: true,
        activeCosmetics: [],
        crateKeys: 0,
        dayClaims: {},
        cratesOpened: 0,
        crateHistory: [],
        boosterInventory: [],
        activeBooster: null,
        crateUnlocks: [],
        widgetLayout: {},
        clockTheme: "plain",
        clockFormat: "12",
        personalization: {
            status: "pending",
            version: 1,
            answers: {}
        },
        quests: { daily: [], weekly: [], lastDailyRoll: "", lastWeeklyRoll: "" }
    };
}

const BUILT_IN_PRESETS = {
    "Student Daily Routine": {
        "Monday": [
        {
          start: "07:00",
          end: "08:00",
          activity: "Wake up & Breakfast",
        },
        {
          start: "08:00",
          end: "15:00",
          activity: "School / College Classes",
           
        },
        {
          start: "15:00",
          end: "16:00",
          activity: "Lunch & Relaxation",
           
        },
        {
          start: "16:00",
          end: "18:00",
          activity: "Study & Homework",
           
        },
        {
          start: "18:00",
          end: "19:30",
          activity: "Exercise & Outdoor Activity",
           
        },
        {
          start: "19:30",
          end: "20:30",
          activity: "Dinner",
           
        },
        {
          start: "20:30",
          end: "22:00",
          activity: "Gaming / Free Time & Read",
           
        }
      ],
      "Tuesday": [
        {
          start: "07:00",
          end: "08:00",
          activity: "Wake up & Breakfast",
           
        },
        {
          start: "08:00",
          end: "15:00",
          activity: "School / College Classes",
           
        },
        {
          start: "15:00",
          end: "16:00",
          activity: "Lunch & Relaxation",
           
        },
        {
          start: "16:00",
          end: "18:00",
          activity: "Study & Homework",
           
        },
        {
          start: "18:00",
          end: "19:30",
          activity: "Exercise & Outdoor Activity",
           
        },
        {
          start: "19:30",
          end: "20:30",
          activity: "Dinner",
           
        },
        {
          start: "20:30",
          end: "22:00",
          activity: "Gaming / Free Time & Read",
           
        }
      ],
      "Wednesday": [
        {
          start: "07:00",
          end: "08:00",
          activity: "Wake up & Breakfast",
           
        },
        {
          start: "08:00",
          end: "15:00",
          activity: "School / College Classes",
           
        },
        {
          start: "15:00",
          end: "16:00",
          activity: "Lunch & Relaxation",
           
        },
        {
          start: "16:00",
          end: "18:00",
          activity: "Study & Homework",
           
        },
        {
          start: "18:00",
          end: "19:30",
          activity: "Exercise & Outdoor Activity",
           
        },
        {
          start: "19:30",
          end: "20:30",
          activity: "Dinner",
           
        },
        {
          start: "20:30",
          end: "22:00",
          activity: "Gaming / Free Time & Read",
           
        }
      ],
      "Thursday": [
        {
          start: "07:00",
          end: "08:00",
          activity: "Wake up & Breakfast",
           
        },
        {
          start: "08:00",
          end: "15:00",
          activity: "School / College Classes",
           
        },
        {
          start: "15:00",
          end: "16:00",
          activity: "Lunch & Relaxation",
           
        },
        {
          start: "16:00",
          end: "18:00",
          activity: "Study & Homework",
           
        },
        {
          start: "18:00",
          end: "19:30",
          activity: "Exercise & Outdoor Activity",
           
        },
        {
          start: "19:30",
          end: "20:30",
          activity: "Dinner",
           
        },
        {
          start: "20:30",
          end: "22:00",
          activity: "Gaming / Free Time & Read",
           
        }
      ],
      "Friday": [
        {
          start: "07:00",
          end: "08:00",
          activity: "Wake up & Breakfast",
           
        },
        {
          start: "08:00",
          end: "15:00",
          activity: "School / College Classes",
           
        },
        {
          start: "15:00",
          end: "16:00",
          activity: "Lunch & Relaxation",
           
        },
        {
          start: "16:00",
          end: "18:00",
          activity: "Study & Homework",
           
        },
        {
          start: "18:00",
          end: "19:30",
          activity: "Exercise & Outdoor Activity",
           
        },
        {
          start: "19:30",
          end: "20:30",
          activity: "Dinner",
           
        },
        {
          start: "20:30",
          end: "22:00",
          activity: "Weekend Movie / Gaming",
           
        }
      ],
      "Saturday": [
        {
          start: "08:30",
          end: "09:30",
          activity: "Breakfast",
           
        },
        {
          start: "09:30",
          end: "12:00",
          activity: "Study & Revision",
           
        },
        {
          start: "12:00",
          end: "13:00",
          activity: "Lunch",
           
        },
        {
          start: "13:00",
          end: "17:00",
          activity: "Gaming / Personal Time",
           
        },
        {
          start: "17:00",
          end: "19:00",
          activity: "Sports & Exercise",
           
        },
        {
          start: "19:00",
          end: "20:30",
          activity: "Dinner & Relax",
           
        },
        {
          start: "20:30",
          end: "22:30",
          activity: "Free Time",
           
        }
      ],
      "Sunday": [
        {
          start: "09:00",
          end: "10:00",
          activity: "Late Breakfast",
           
        },
        {
          start: "10:00",
          end: "12:30",
          activity: "Free Time & Hobbies",
           
        },
        {
          start: "12:30",
          end: "13:30",
          activity: "Lunch",
           
        },
        {
          start: "13:30",
          end: "15:30",
          activity: "Light Study & Prep for Week",
           
        },
        {
          start: "15:30",
          end: "18:00",
          activity: "Relax & Wind Down",
           
        },
        {
          start: "18:00",
          end: "19:30",
          activity: "Exercise / Walk",
           
        },
        {
          start: "19:30",
          end: "20:30",
          activity: "Dinner",
           
        },
        {
          start: "20:30",
          end: "22:00",
          activity: "Read & Sleep Early",
           
        }
      ]
    },
    "9-to-5 Work & Productivity": {
      "Monday": [
        {
          start: "07:00",
          end: "08:00",
          activity: "Morning Exercise & Breakfast",
           
        },
        {
          start: "08:00",
          end: "09:00",
          activity: "Commute / Prep Workday",
           
        },
        {
          start: "09:00",
          end: "12:00",
          activity: "Deep Work / Focus Blocks",
           
        },
        {
          start: "12:00",
          end: "13:00",
          activity: "Lunch Break",
           
        },
        {
          start: "13:00",
          end: "17:00",
          activity: "Meetings & Collaborative Work",
           
        },
        {
          start: "17:00",
          end: "18:30",
          activity: "Exercise & Unwind",
           
        },
        {
          start: "18:30",
          end: "19:30",
          activity: "Dinner",
           
        },
        {
          start: "19:30",
          end: "22:00",
          activity: "Relax & Personal Projects",
           
        }
      ],
      "Tuesday": [
        {
          start: "07:00",
          end: "08:00",
          activity: "Morning Exercise & Breakfast",
           
        },
        {
          start: "08:00",
          end: "09:00",
          activity: "Commute / Prep Workday",
           
        },
        {
          start: "09:00",
          end: "12:00",
          activity: "Deep Work / Focus Blocks",
           
        },
        {
          start: "12:00",
          end: "13:00",
          activity: "Lunch Break",
           
        },
        {
          start: "13:00",
          end: "17:00",
          activity: "Meetings & Collaborative Work",
           
        },
        {
          start: "17:00",
          end: "18:30",
          activity: "Exercise & Unwind",
           
        },
        {
          start: "18:30",
          end: "19:30",
          activity: "Dinner",
           
        },
        {
          start: "19:30",
          end: "22:00",
          activity: "Relax & Personal Projects",
           
        }
      ],
      "Wednesday": [
        {
          start: "07:00",
          end: "08:00",
          activity: "Morning Exercise & Breakfast",
           
        },
        {
          start: "08:00",
          end: "09:00",
          activity: "Commute / Prep Workday",
           
        },
        {
          start: "09:00",
          end: "12:00",
          activity: "Deep Work / Focus Blocks",
           
        },
        {
          start: "12:00",
          end: "13:00",
          activity: "Lunch Break",
           
        },
        {
          start: "13:00",
          end: "17:00",
          activity: "Meetings & Collaborative Work",
           
        },
        {
          start: "17:00",
          end: "18:30",
          activity: "Exercise & Unwind",
           
        },
        {
          start: "18:30",
          end: "19:30",
          activity: "Dinner",
           
        },
        {
          start: "19:30",
          end: "22:00",
          activity: "Relax & Personal Projects",
           
        }
      ],
      "Thursday": [
        {
          start: "07:00",
          end: "08:00",
          activity: "Morning Exercise & Breakfast",
           
        },
        {
          start: "08:00",
          end: "09:00",
          activity: "Commute / Prep Workday",
           
        },
        {
          start: "09:00",
          end: "12:00",
          activity: "Deep Work / Focus Blocks",
           
        },
        {
          start: "12:00",
          end: "13:00",
          activity: "Lunch Break",
           
        },
        {
          start: "13:00",
          end: "17:00",
          activity: "Meetings & Collaborative Work",
           
        },
        {
          start: "17:00",
          end: "18:30",
          activity: "Exercise & Unwind",
           
        },
        {
          start: "18:30",
          end: "19:30",
          activity: "Dinner",
           
        },
        {
          start: "19:30",
          end: "22:00",
          activity: "Relax & Personal Projects",
           
        }
      ],
      "Friday": [
        {
          start: "07:00",
          end: "08:00",
          activity: "Morning Exercise & Breakfast",
           
        },
        {
          start: "08:00",
          end: "09:00",
          activity: "Commute / Prep Workday",
           
        },
        {
          start: "09:00",
          end: "12:00",
          activity: "Deep Work / Focus Blocks",
           
        },
        {
          start: "12:00",
          end: "13:00",
          activity: "Lunch Break",
           
        },
        {
          start: "13:00",
          end: "17:00",
          activity: "Wrap Up Weekly Tasks",
           
        },
        {
          start: "17:00",
          end: "18:30",
          activity: "Exercise & Unwind",
           
        },
        {
          start: "18:30",
          end: "20:00",
          activity: "Dinner",
           
        },
        {
          start: "20:00",
          end: "23:00",
          activity: "Weekend Social & Chill",
           
        }
      ],
      "Saturday": [
        {
          start: "08:30",
          end: "09:30",
          activity: "Breakfast",
           
        },
        {
          start: "09:30",
          end: "12:30",
          activity: "Hobbies & Side Projects",
           
        },
        {
          start: "12:30",
          end: "13:30",
          activity: "Lunch",
           
        },
        {
          start: "13:30",
          end: "18:00",
          activity: "Free Time & Outings",
           
        },
        {
          start: "18:00",
          end: "19:30",
          activity: "Physical Activity",
           
        },
        {
          start: "19:30",
          end: "21:00",
          activity: "Dinner",
           
        }
      ],
      "Sunday": [
        {
          start: "09:00",
          end: "10:00",
          activity: "Breakfast",
           
        },
        {
          start: "10:00",
          end: "13:00",
          activity: "Relax & Media",
           
        },
        {
          start: "13:00",
          end: "14:00",
          activity: "Lunch",
           
        },
        {
          start: "14:00",
          end: "17:00",
          activity: "Personal Errand / Planning",
           
        },
        {
          start: "17:00",
          end: "18:30",
          activity: "Exercise / Walk",
           
        },
        {
          start: "18:30",
          end: "20:00",
          activity: "Dinner",
           
        },
        {
          start: "20:00",
          end: "22:00",
          activity: "Read & Wind Down",
           
        }
      ]
    },
    "Intensive Exam Prep": {
      "Monday": [
        {
          start: "07:30",
          end: "08:30",
          activity: "Breakfast & Morning Prep",
           
        },
        {
          start: "08:30",
          end: "11:30",
          activity: "Study Block 1 (Core Subject)",
           
        },
        {
          start: "11:30",
          end: "12:00",
          activity: "Break / Walk",
           
        },
        {
          start: "12:00",
          end: "13:30",
          activity: "Study Block 2 (Revision)",
           
        },
        {
          start: "13:30",
          end: "14:30",
          activity: "Lunch Break",
           
        },
        {
          start: "14:30",
          end: "17:00",
          activity: "Study Block 3 (Practice Tests)",
           
        },
        {
          start: "17:00",
          end: "18:30",
          activity: "Exercise & Outdoor Break",
           
        },
        {
          start: "18:30",
          end: "19:30",
          activity: "Study Block 4 (Light Review)",
           
        },
        {
          start: "19:30",
          end: "20:30",
          activity: "Dinner",
           
        },
        {
          start: "20:30",
          end: "22:00",
          activity: "Relax & Read",
           
        }
      ],
      "Tuesday": [
        {
          start: "07:30",
          end: "08:30",
          activity: "Breakfast & Morning Prep",
           
        },
        {
          start: "08:30",
          end: "11:30",
          activity: "Study Block 1 (Core Subject)",
           
        },
        {
          start: "11:30",
          end: "12:00",
          activity: "Break / Walk",
           
        },
        {
          start: "12:00",
          end: "13:30",
          activity: "Study Block 2 (Revision)",
           
        },
        {
          start: "13:30",
          end: "14:30",
          activity: "Lunch Break",
           
        },
        {
          start: "14:30",
          end: "17:00",
          activity: "Study Block 3 (Practice Tests)",
           
        },
        {
          start: "17:00",
          end: "18:30",
          activity: "Exercise & Outdoor Break",
           
        },
        {
          start: "18:30",
          end: "19:30",
          activity: "Study Block 4 (Light Review)",
           
        },
        {
          start: "19:30",
          end: "20:30",
          activity: "Dinner",
           
        },
        {
          start: "20:30",
          end: "22:00",
          activity: "Relax & Read",
           
        }
      ],
      "Wednesday": [
        {
          start: "07:30",
          end: "08:30",
          activity: "Breakfast & Morning Prep",
           
        },
        {
          start: "08:30",
          end: "11:30",
          activity: "Study Block 1 (Core Subject)",
           
        },
        {
          start: "11:30",
          end: "12:00",
          activity: "Break / Walk",
           
        },
        {
          start: "12:00",
          end: "13:30",
          activity: "Study Block 2 (Revision)",
           
        },
        {
          start: "13:30",
          end: "14:30",
          activity: "Lunch Break",
           
        },
        {
          start: "14:30",
          end: "17:00",
          activity: "Study Block 3 (Practice Tests)",
           
        },
        {
          start: "17:00",
          end: "18:30",
          activity: "Exercise & Outdoor Break",
           
        },
        {
          start: "18:30",
          end: "19:30",
          activity: "Study Block 4 (Light Review)",
           
        },
        {
          start: "19:30",
          end: "20:30",
          activity: "Dinner",
           
        },
        {
          start: "20:30",
          end: "22:00",
          activity: "Relax & Read",
           
        }
      ],
      "Thursday": [
        {
          start: "07:30",
          end: "08:30",
          activity: "Breakfast & Morning Prep",
           
        },
        {
          start: "08:30",
          end: "11:30",
          activity: "Study Block 1 (Core Subject)",
           
        },
        {
          start: "11:30",
          end: "12:00",
          activity: "Break / Walk",
           
        },
        {
          start: "12:00",
          end: "13:30",
          activity: "Study Block 2 (Revision)",
           
        },
        {
          start: "13:30",
          end: "14:30",
          activity: "Lunch Break",
           
        },
        {
          start: "14:30",
          end: "17:00",
          activity: "Study Block 3 (Practice Tests)",
           
        },
        {
          start: "17:00",
          end: "18:30",
          activity: "Exercise & Outdoor Break",
           
        },
        {
          start: "18:30",
          end: "19:30",
          activity: "Study Block 4 (Light Review)",
           
        },
        {
          start: "19:30",
          end: "20:30",
          activity: "Dinner",
           
        },
        {
          start: "20:30",
          end: "22:00",
          activity: "Relax & Read",
           
        }
      ],
      "Friday": [
        {
          start: "07:30",
          end: "08:30",
          activity: "Breakfast & Morning Prep",
           
        },
        {
          start: "08:30",
          end: "11:30",
          activity: "Study Block 1 (Core Subject)",
           
        },
        {
          start: "11:30",
          end: "12:00",
          activity: "Break / Walk",
           
        },
        {
          start: "12:00",
          end: "13:30",
          activity: "Study Block 2 (Revision)",
           
        },
        {
          start: "13:30",
          end: "14:30",
          activity: "Lunch Break",
           
        },
        {
          start: "14:30",
          end: "17:00",
          activity: "Study Block 3 (Practice Tests)",
           
        },
        {
          start: "17:00",
          end: "18:30",
          activity: "Exercise & Outdoor Break",
           
        },
        {
          start: "18:30",
          end: "19:30",
          activity: "Study Block 4 (Light Review)",
           
        },
        {
          start: "19:30",
          end: "20:30",
          activity: "Dinner",
           
        },
        {
          start: "20:30",
          end: "22:00",
          activity: "Relax & Read",
           
        }
      ],
      "Saturday": [
        {
          start: "08:00",
          end: "09:00",
          activity: "Breakfast",
           
        },
        {
          start: "09:00",
          end: "12:00",
          activity: "Study Mock Exam",
           
        },
        {
          start: "12:00",
          end: "13:00",
          activity: "Lunch",
           
        },
        {
          start: "13:00",
          end: "16:00",
          activity: "Gaming / Free Time Break",
           
        },
        {
          start: "16:00",
          end: "18:00",
          activity: "Light Study & Review Errors",
           
        },
        {
          start: "18:00",
          end: "19:30",
          activity: "Exercise & Walk",
           
        },
        {
          start: "19:30",
          end: "20:30",
          activity: "Dinner",
           
        },
        {
          start: "20:30",
          end: "22:00",
          activity: "Relax",
           
        }
      ],
      "Sunday": [
        {
          start: "08:30",
          end: "09:30",
          activity: "Breakfast",
           
        },
        {
          start: "09:30",
          end: "12:00",
          activity: "Study Summary & Prep for Next Week",
           
        },
        {
          start: "12:00",
          end: "13:00",
          activity: "Lunch",
           
        },
        {
          start: "13:00",
          end: "18:00",
          activity: "Rest & Recovery (Do whatever)",
           
        },
        {
          start: "18:00",
          end: "19:30",
          activity: "Light Physical Activity / Walk",
           
        },
        {
          start: "19:30",
          end: "20:30",
          activity: "Dinner",
           
        },
        {
          start: "20:30",
          end: "22:00",
          activity: "Read & Sleep Early",
           
        }
      ]
    }
};

const DAYS = [
    "Monday",
    "Tuesday",
    "Wednesday",
    "Thursday",
    "Friday",
    "Saturday",
    "Sunday"
];

const STORAGE_KEY = "Momento_data_v5";
const AUTH_ACCOUNTS_KEY = "Momento_accounts_v1";
const AUTH_SESSION_KEY = "Momento_session_v1";
let currentUser = null;
let _authProfileHydrated = false;
let _authHydratedUserId = null;

function showAuthScreen() {
    try { document.body.classList.add('auth-visible'); } catch (e) {}
    try { const w = document.getElementById('ai-chat-widget'); if (w) { w.classList.remove('ai-chat-fullscreen'); const win = document.getElementById('ai-chat-window'); if (win) win.classList.add('chat-hidden'); } } catch (e) {}

    const el = document.getElementById("auth-screen");
    if (el) el.classList.remove("hidden");
    document.body.classList.add("auth-locked");
}

function hideAuthScreen() {
    try { document.body.classList.remove('auth-visible'); } catch (e) {}

    const el = document.getElementById("auth-screen");
    if (el) el.classList.add("hidden");
    document.body.classList.remove("auth-locked");
}

function setAuthError(msg) {
    const err = document.getElementById("auth-error");
    if (!err) return;
    if (msg) {
        err.textContent = msg;
        err.classList.remove("hidden");
    } else {
        err.textContent = "";
        err.classList.add("hidden");
    }
}

function initAuthUI() {
    const authScreen = document.getElementById("auth-screen");
    if (!authScreen) return;

    const authSub = document.getElementById("auth-sub");
    if (authSub) authSub.textContent = "Sign in to securely load your data across devices";

    const authCard = authScreen.querySelector(".auth-card");
    if (!authCard) return;

    
    let googleBtn = document.getElementById("google-signin-btn");
    if (!googleBtn) {
        googleBtn = document.createElement("button");
        googleBtn.id = "google-signin-btn";
        googleBtn.type = "button";
        googleBtn.className = "auth-submit google-signin-btn";
        googleBtn.innerHTML = '<img src="https://www.gstatic.com/firebasejs/ui/2.0.0/images/auth/google.svg" alt="Google icon" width="18" height="18" /> Sign in with Google';
        authCard.appendChild(googleBtn);
    }

    if (googleBtn && !googleBtn.dataset.oauthWired) {
        googleBtn.dataset.oauthWired = "1";
        googleBtn.type = "button";
        googleBtn.removeAttribute("disabled");
        googleBtn.style.cursor = "pointer";
        const go = function (e) {
            if (e) { e.preventDefault(); e.stopPropagation(); }
            supabaseSignInWithGoogle();
        };
        googleBtn.addEventListener("click", go);
        googleBtn.onclick = go;
    }

    let discordBtn = document.getElementById("discord-signin-btn");
    if (!discordBtn) {
        discordBtn = document.createElement("button");
        discordBtn.id = "discord-signin-btn";
        discordBtn.type = "button";
        discordBtn.className = "auth-submit discord-signin-btn";
        discordBtn.innerHTML = '<svg class="discord-logo" width="20" height="20" viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path fill="currentColor" d="M20.317 4.37a19.791 19.791 0 0 0-4.885-1.515.074.074 0 0 0-.079.037c-.21.375-.444.864-.608 1.25a18.27 18.27 0 0 0-5.487 0 12.64 12.64 0 0 0-.617-1.25.077.077 0 0 0-.079-.037A19.736 19.736 0 0 0 3.677 4.37a.07.07 0 0 0-.032.027C.533 9.046-.32 13.58.099 18.057a.082.082 0 0 0 .031.057 19.9 19.9 0 0 0 5.993 3.03.078.078 0 0 0 .084-.028 14.09 14.09 0 0 0 1.226-1.994.076.076 0 0 0-.041-.106 13.107 13.107 0 0 1-1.872-.892.077.077 0 0 1-.008-.128 10.2 10.2 0 0 0 .372-.292.074.074 0 0 1 .077-.01c3.928 1.793 8.18 1.793 12.062 0a.074.074 0 0 1 .078.01c.12.098.246.198.373.292a.077.077 0 0 1-.006.127 12.299 12.299 0 0 1-1.873.892.077.077 0 0 0-.041.107c.36.698.772 1.362 1.225 1.993a.076.076 0 0 0 .084.028 19.839 19.839 0 0 0 6.002-3.03.077.077 0 0 0 .032-.054c.5-5.177-.838-9.674-3.549-13.66a.061.061 0 0 0-.031-.03zM8.02 15.33c-1.183 0-2.157-1.085-2.157-2.419 0-1.333.956-2.419 2.157-2.419 1.21 0 2.176 1.096 2.157 2.42 0 1.333-.956 2.418-2.157 2.418zm7.975 0c-1.183 0-2.157-1.085-2.157-2.419 0-1.333.955-2.419 2.157-2.419 1.21 0 2.176 1.096 2.157 2.42 0 1.333-.946 2.418-2.157 2.418z"/></svg> Sign in with Discord';
        if (googleBtn && googleBtn.parentNode) {
            googleBtn.parentNode.insertBefore(discordBtn, googleBtn.nextSibling);
        } else {
            authCard.appendChild(discordBtn);
        }
    }
    if (discordBtn && !discordBtn.dataset.oauthWired) {
        discordBtn.dataset.oauthWired = "1";
        discordBtn.type = "button";
        discordBtn.removeAttribute("disabled");
        discordBtn.style.cursor = "pointer";
        const goD = function (e) {
            if (e) { e.preventDefault(); e.stopPropagation(); }
            supabaseSignInWithDiscord();
        };
        discordBtn.addEventListener("click", goD);
        discordBtn.onclick = goD;
    }

    let localWrap = document.getElementById("local-auth-wrap");
    if (!localWrap) {
        localWrap = document.createElement("div");
        localWrap.id = "local-auth-wrap";
        localWrap.className = "local-auth-wrap";
        localWrap.innerHTML =
            '<div class="auth-or"><span>or</span></div>' +
            '<button type="button" id="local-auth-toggle" class="auth-local-toggle">Use a local account (offline)</button>' +
            '<form id="auth-form" class="auth-form hidden" autocomplete="on">' +
            '  <div class="auth-tabs" id="auth-tabs">' +
            '    <button type="button" class="auth-tab active" data-mode="login">Log in</button>' +
            '    <button type="button" class="auth-tab" data-mode="signup">Sign up</button>' +
            '  </div>' +
            '  <label class="auth-label">Username' +
            '    <input id="auth-username" type="text" name="username" autocomplete="username" placeholder="e.g. alex" minlength="3" maxlength="24" required />' +
            '  </label>' +
            '  <label class="auth-label">Password' +
            '    <input id="auth-password" type="password" name="password" autocomplete="current-password" placeholder="••••••••" minlength="4" required />' +
            '  </label>' +
            '  <button type="submit" id="auth-local-submit" class="auth-submit auth-local-submit">Log in</button>' +
            '  <p class="auth-hint">Saved on this PC as <code>C:\\Momento\\users.json</code> (Electron). Works offline, no Google/Discord needed.</p>' +
            '</form>';
        const anchor = document.getElementById("discord-signin-btn") || googleBtn;
        if (anchor && anchor.parentNode) {
            anchor.parentNode.insertBefore(localWrap, anchor.nextSibling);
        } else {
            authCard.appendChild(localWrap);
        }
    }

    let authError = document.getElementById("auth-error");
    if (!authError) {
        authError = document.createElement("p");
        authError.id = "auth-error";
        authError.className = "auth-error hidden";
        authCard.appendChild(authError);
    }

    if (!localWrap.dataset.wired) {
        localWrap.dataset.wired = "1";
        let mode = "login";
        const form = document.getElementById("auth-form");
        const toggle = document.getElementById("local-auth-toggle");
        const submitBtn = document.getElementById("auth-local-submit");
        const tabs = document.getElementById("auth-tabs");

        toggle.addEventListener("click", () => {
            form.classList.toggle("hidden");
            toggle.textContent = form.classList.contains("hidden")
                ? "Use a local account (offline)"
                : "Hide local account";
        });

        tabs.querySelectorAll(".auth-tab").forEach((tab) => {
            tab.addEventListener("click", () => {
                mode = tab.dataset.mode || "login";
                tabs.querySelectorAll(".auth-tab").forEach((t) => t.classList.toggle("active", t === tab));
                submitBtn.textContent = mode === "signup" ? "Create account" : "Log in";
                const pw = document.getElementById("auth-password");
                if (pw) pw.autocomplete = mode === "signup" ? "new-password" : "current-password";
                setAuthError("");
            });
        });

        form.addEventListener("submit", async (e) => {
            e.preventDefault();
            setAuthError("");
            const username = (document.getElementById("auth-username").value || "").trim();
            const password = document.getElementById("auth-password").value || "";
            submitBtn.disabled = true;
            try {
                if (mode === "signup") await authSignup(username, password);
                else await authLogin(username, password);
            } catch (err) {
                console.error("[Auth] local auth error:", err);
                setAuthError(err.message || String(err));
                showToast(err.message || "Auth failed", "error");
            } finally {
                submitBtn.disabled = false;
            }
        });
    }
}

function countScheduleBlocks(schedules) {
    if (!schedules || typeof schedules !== "object") return 0;
    let n = 0;
    Object.keys(schedules).forEach((day) => {
        const arr = schedules[day];
        if (Array.isArray(arr)) n += arr.filter(b => b && !b.isSleep).length;
    });
    return n;
}

function isMeaningfulAppData(obj) {
    if (!obj || typeof obj !== "object") return false;
    if (Number(obj.xp) > 0) return true;
    if (Number(obj.streak) > 0) return true;
    if (Number(obj.totalTasksCompleted) > 0) return true;
    if (Number(obj.crateKeys) > 0) return true;
    if (Array.isArray(obj.todos) && obj.todos.length > 0) return true;
    if (countScheduleBlocks(obj.schedules) > 0) return true;
    if (Array.isArray(obj.rewardsUnlocked) && obj.rewardsUnlocked.length > 0) return true;
    if (Array.isArray(obj.calendarEvents) && obj.calendarEvents.length > 0) return true;
    if (Array.isArray(obj.crateHistory) && obj.crateHistory.length > 0) return true;
    if (Array.isArray(obj.boosterInventory) && obj.boosterInventory.length > 0) return true;
    if (Array.isArray(obj.crateUnlocks) && obj.crateUnlocks.length > 0) return true;
    if (Array.isArray(obj.dismissedMissedEvents) && obj.dismissedMissedEvents.length > 0) return true;
    if (obj.notes && typeof obj.notes === "object" && Object.values(obj.notes).some(v => String(v || "").trim())) return true;
    if (obj.presets && typeof obj.presets === "object" && Object.keys(obj.presets).length > 0) return true;
    if (obj.focusLog && typeof obj.focusLog === "object" && Object.values(obj.focusLog).some(v => Number(v) > 0)) return true;
    if (obj.dayClaims && typeof obj.dayClaims === "object" && Object.keys(obj.dayClaims).length > 0) return true;
    if (obj.activeBooster) return true;
    if (String(obj.customRankTitle || "").trim()) return true;
    if (String(obj.profileFlair || "").trim()) return true;
    if (obj.themeAliases && typeof obj.themeAliases === "object" && Object.keys(obj.themeAliases).length > 0) return true;
    if (obj.lastCompletedDate) return true;
    return false;
}

function readLocalUserPayload(username) {
    if (!username) return null;
    try {
        const key = "momento_user_data_" + username;
        const profileKey = typeof profileStorageKey === "function" ? profileStorageKey(username) : null;
        const raw = localStorage.getItem(key) || (profileKey ? localStorage.getItem(profileKey) : null);
        if (!raw) return null;
        const parsed = JSON.parse(raw);
        return parsed && typeof parsed === "object" ? parsed : null;
    } catch (e) {
        return null;
    }
}

const NEWER_WINS_KEYS = ["xp", "streak", "totalTasksCompleted", "crateKeys", "cratesOpened", "todoSlotBonus",
    "schedules", "notes", "presets", "todos", "calendarEvents", "dismissedMissedEvents", "missedEventAnswers",
    "crateHistory", "boosterInventory", "crateUnlocks", "rewardsUnlocked", "quests", "widgetLayout",
    "themeAliases", "activeCosmetics", "hiddenBuiltInPresets", "dayClaims", "lastCompletedDate", "lastResetWeek",
    "activeBooster", "builtInPresetsRemoved", "appliedRoutine", "theme", "themeId", "preferredChime",
    "customRankTitle", "profileFlair", "completionLog", "recurringRoutine"];

function maxCounts(a, b) {
    const A = (a && typeof a === "object") ? a : {};
    const B = (b && typeof b === "object") ? b : {};
    const out = {};
    Object.keys(A).concat(Object.keys(B)).forEach(k => {
        const x = A[k], y = B[k];
        if ((x && typeof x === "object") || (y && typeof y === "object")) { out[k] = maxCounts(x, y); return; }
        out[k] = Math.max(Number(x) || 0, Number(y) || 0);
    });
    return out;
}

function orBlockDone(target, other) {
    if (!target || !other || typeof target !== "object" || typeof other !== "object") return;
    Object.keys(other).forEach(day => {
        const t = target[day], o = other[day];
        if (!Array.isArray(t) || !Array.isArray(o) || t.length !== o.length) return;
        t.forEach((b, i) => { if (b && o[i] && o[i].completed) b.completed = true; });
    });
}

function mergeAppData(local, remote) {
    const out = Object.assign({}, local || {}, remote || {});
    const L = local || {};
    const R = remote || {};

    const num = (a, b) => {
        const av = Number(a) || 0, bv = Number(b) || 0;
        return Math.max(av, bv);
    };
    const arr = (a, b) => {
        const av = Array.isArray(a) ? a : [];
        const bv = Array.isArray(b) ? b : [];
        if (!av.length) return bv;
        if (!bv.length) return av;
        const seen = new Set();
        const merged = [];
        av.concat(bv).forEach(item => {
            const key = (item && typeof item === "object" && item.id != null)
                ? "id:" + item.id
                : "v:" + JSON.stringify(item);
            if (key && seen.has(key)) return;
            if (key) seen.add(key);
            merged.push(item);
        });
        return merged;
    };
    const blockList = (a, b) => {
        const av = Array.isArray(a) ? a : [];
        const bv = Array.isArray(b) ? b : [];
        const chosen = av.length ? av : bv;
        const seen = new Set();
        const out = [];
        chosen.forEach(item => {
            if (!item) return;
            const hasSig = item.start != null || item.end != null || item.task != null || item.activity != null;
            const key = hasSig
                ? "b:" + (item.start || "") + "|" + (item.end || "") + "|" + (item.task || item.activity || "")
                : null;
            if (key) {
                if (seen.has(key)) return;
                seen.add(key);
            }
            out.push(item);
        });
        return out;
    };
    const obj = (a, b, listMerge) => {
        const merge = listMerge || arr;
        const av = (a && typeof a === "object") ? a : {};
        const bv = (b && typeof b === "object") ? b : {};
        const outObj = Object.assign({}, bv, av);
        Object.keys(bv).forEach(k => {
            const av2 = av[k], bv2 = bv[k];
            if (Array.isArray(bv2)) { outObj[k] = merge(av2, bv2); return; }
            if (av2 == null) outObj[k] = bv2;
            else if (bv2 && typeof bv2 === "object") outObj[k] = obj(av2, bv2, listMerge);
            else if (av2 === "" || av2 == null) outObj[k] = bv2;
            else if (bv2 !== "" && bv2 != null && av2 === undefined) outObj[k] = bv2;
        });
        return outObj;
    };
    const strList = (a, b) => {
        const av = Array.isArray(a) ? a : [];
        const bv = Array.isArray(b) ? b : [];
        const out = [];
        av.concat(bv).forEach(v => { if (out.indexOf(v) === -1) out.push(v); });
        return out;
    };

    out.xp = num(L.xp, R.xp);
    out.streak = num(L.streak, R.streak);
    out.totalTasksCompleted = num(L.totalTasksCompleted, R.totalTasksCompleted);
    out.crateKeys = num(L.crateKeys, R.crateKeys);
    out.cratesOpened = num(L.cratesOpened, R.cratesOpened);
    out.todoSlotBonus = num(L.todoSlotBonus, R.todoSlotBonus);
    out.schedules = obj(L.schedules, R.schedules, blockList);
    out.notes = obj(L.notes, R.notes);
    out.presets = obj(L.presets, R.presets, blockList);
    out.todos = arr(L.todos, R.todos);
    out.calendarEvents = arr(L.calendarEvents, R.calendarEvents);
    out.dismissedMissedEvents = arr(L.dismissedMissedEvents, R.dismissedMissedEvents);
    out.missedEventAnswers = obj(L.missedEventAnswers, R.missedEventAnswers);
    out.crateHistory = arr(L.crateHistory, R.crateHistory);
    out.boosterInventory = arr(L.boosterInventory, R.boosterInventory);
    out.crateUnlocks = arr(L.crateUnlocks, R.crateUnlocks);
    out.rewardsUnlocked = arr(L.rewardsUnlocked, R.rewardsUnlocked);
    out.focusLog = maxCounts(L.focusLog, R.focusLog);
    out.questStats = maxCounts(L.questStats, R.questStats);
    out.dayClaims = obj(L.dayClaims, R.dayClaims);
    out.widgetLayout = obj(L.widgetLayout, R.widgetLayout);
    out.themeAliases = obj(L.themeAliases, R.themeAliases);
    out.quests = obj(L.quests, R.quests);
    out.personalization = obj(L.personalization, R.personalization);
    out.activeCosmetics = arr(L.activeCosmetics, R.activeCosmetics);
    out.hiddenBuiltInPresets = strList(L.hiddenBuiltInPresets, R.hiddenBuiltInPresets);
    if (L.builtInPresetsRemoved !== undefined) out.builtInPresetsRemoved = !!L.builtInPresetsRemoved;
    else if (R.builtInPresetsRemoved !== undefined) out.builtInPresetsRemoved = !!R.builtInPresetsRemoved;
    if (!out.activeBooster && R.activeBooster) out.activeBooster = R.activeBooster;
    if (!L.customRankTitle && R.customRankTitle) out.customRankTitle = R.customRankTitle;
    if (!L.profileFlair && R.profileFlair) out.profileFlair = R.profileFlair;
    if (!L.lastCompletedDate && R.lastCompletedDate) out.lastCompletedDate = R.lastCompletedDate;
    if (!L.lastResetWeek && R.lastResetWeek) out.lastResetWeek = R.lastResetWeek;
    const lt = Number(L.savedAt) || 0, rt = Number(R.savedAt) || 0;
    const lFull = isMeaningfulAppData(L), rFull = isMeaningfulAppData(R);
    if (lFull !== rFull) {
        const full = lFull ? L : R;
        NEWER_WINS_KEYS.forEach(k => { if (full[k] !== undefined && full[k] !== null) out[k] = full[k]; });
        out.savedAt = Math.max(lt, rt);
        return out;
    }
    if (lt || rt) {
        const winner = rt > lt ? R : L;
        NEWER_WINS_KEYS.forEach(k => { if (winner[k] !== undefined && winner[k] !== null) out[k] = winner[k]; });
        orBlockDone(out.schedules, rt > lt ? L.schedules : R.schedules);
    }
    out.savedAt = Math.max(lt, rt);
    return out;
}

function applyProfileData(parsed) {
    const pendingLocal = takePendingLocalMerge();
    if (pendingLocal) {
        parsed = mergeAppData(pendingLocal, parsed && typeof parsed === "object" ? parsed : {});
        try { showToast("Your local data was merged into this online account.", "success"); } catch (e) {}
    }
    if (!parsed || typeof parsed !== "object") return;
    try {
        if (!isMeaningfulAppData(parsed) && isMeaningfulAppData(typeof data !== "undefined" ? data : null)) {
            console.warn("[applyProfileData] kept local data, cloud payload was empty");
            return;
        }
    } catch (e) {}
    const stored = currentUser ? readLocalUserPayload(currentUser) : null;
    const base = stored ? mergeAppData(data, stored) : data;
    const merged = mergeAppData(base, parsed);
    if (typeof applyAppDataObject === "function") {
        applyAppDataObject(merged);
    } else {
        data.schedules = parsed.schedules || {};
        data.notes = parsed.notes || {};
        data.presets = parsed.presets || {};
        data.currentDay = getTodayIndex();
        data.appliedRoutine = parsed.appliedRoutine || "Custom";
        data.lastResetWeek = parsed.lastResetWeek || getWeekIdentifier();
        data.notificationsEnabled = !!parsed.notificationsEnabled;
        data.theme = parsed.theme || data.theme;
        data.xp = parsed.xp || 0;
        data.streak = parsed.streak || 0;
        data.lastCompletedDate = parsed.lastCompletedDate || null;
        data.totalTasksCompleted = parsed.totalTasksCompleted || 0;
        data.todos = Array.isArray(parsed.todos) ? parsed.todos : [];
        data.calendarEvents = Array.isArray(parsed.calendarEvents) ? parsed.calendarEvents : [];
        data.dismissedMissedEvents = Array.isArray(parsed.dismissedMissedEvents) ? parsed.dismissedMissedEvents : (data.dismissedMissedEvents || []);
        data.missedEventAnswers = (parsed.missedEventAnswers && typeof parsed.missedEventAnswers === "object") ? parsed.missedEventAnswers : (data.missedEventAnswers || {});
        if (parsed.sfxEnabled !== undefined) data.sfxEnabled = !!parsed.sfxEnabled;
        if (parsed.levelUpSoundEnabled !== undefined) data.levelUpSoundEnabled = !!parsed.levelUpSoundEnabled;
        if (parsed.confettiEnabled !== undefined) data.confettiEnabled = !!parsed.confettiEnabled;
        data.activeCosmetics = Array.isArray(parsed.activeCosmetics) ? parsed.activeCosmetics : [];
        data.crateKeys = Number(parsed.crateKeys) || 0;
        if (!data.dayClaims || typeof data.dayClaims !== "object") data.dayClaims = (parsed.dayClaims && typeof parsed.dayClaims === "object") ? parsed.dayClaims : {};
        data.cratesOpened = Number(parsed.cratesOpened) || 0;
        data.crateHistory = Array.isArray(parsed.crateHistory) ? parsed.crateHistory : [];
        data.boosterInventory = Array.isArray(parsed.boosterInventory) ? parsed.boosterInventory : [];
        data.activeBooster = parsed.activeBooster || null;
        data.crateUnlocks = Array.isArray(parsed.crateUnlocks) ? parsed.crateUnlocks : [];
        data.recurringRoutine = (typeof parsed.recurringRoutine === "string" && parsed.recurringRoutine) ? parsed.recurringRoutine : null;
        data.completionLog = (parsed.completionLog && typeof parsed.completionLog === "object") ? parsed.completionLog : {};

        data.widgetLayout = (parsed.widgetLayout && typeof parsed.widgetLayout === 'object') ? parsed.widgetLayout : {};
        data.rewardsUnlocked = Array.isArray(parsed.rewardsUnlocked) ? parsed.rewardsUnlocked : [];
        data.themeId = parsed.themeId || "purple";
        data.preferredChime = parsed.preferredChime || "default";
        data.hiddenBuiltInPresets = Array.isArray(parsed.hiddenBuiltInPresets)
            ? parsed.hiddenBuiltInPresets
            : [];
        data.builtInPresetsRemoved = parsed.builtInPresetsRemoved !== undefined
            ? !!parsed.builtInPresetsRemoved
            : true;
    }
    syncBuiltInPresets();
    ensureDays();
    saveData(true);
}

function finishAuth() {
    hideAuthScreen();
    const chip = document.getElementById("profile-chip");
    if (chip) {
        chip.classList.remove("hidden");
        chip.onclick = openProfileMenu;
        
        const session = typeof getSession === "function" ? getSession() : null;
        function setChipInitial(name) {
            const raw = (name || "U").trim();
            const letter = raw.charAt(0).toUpperCase() || "U";
            chip.textContent = letter;
            chip.title = "Account, " + raw;
        }
        if (session && session.username) {
            setChipInitial(session.username);
        } else if (currentUser && !String(currentUser).includes("-")) {
            setChipInitial(currentUser);
        } else if (supabaseClient && supabaseClient.auth) {
            supabaseClient.auth.getUser().then(({ data: { user } }) => {
                const displayName = user?.email ? user.email.split("@")[0] : (currentUser || "user");
                setChipInitial(displayName);
            }).catch(() => {
                setChipInitial(currentUser || "user");
            });
        } else {
            setChipInitial(currentUser || "user");
        }
    }
    try {
        checkAutoWeeklyReset();
        ensureDays();
        applySavedTheme();
        ["crates-page", "boosters-page", "calendar-page", "timeline-page", "music-page",
         "todo-drawer", "app-settings-panel", "quests-panel"].forEach(id => {
            const el = document.getElementById(id);
            if (el) {
                el.classList.remove("show");
                el.classList.add("hidden");
                el.setAttribute("aria-hidden", "true");
            }
        });
        syncAppScreenBackdrop();
        buildDayTabs();
        populatePresetMenus();
        renderPresetsManager();
        renderCurrentDay();
        updateClock();
        try { scheduleAutoBackupTicker(); } catch (e) {}
        updateXPDisplay();
        renderThemeSwatches();
        renderChimeSwatches();
        updateFeatureLocks();
        if (typeof initLocalLibrary === "function") initLocalLibrary();
    } catch (e) {
        console.error(e);
    }

    try {
        const cfg = _deviceConfig || DEFAULT_DEVICE_CONFIG;
        const needCl = String(cfg.changelogVersionShown || "") !== String(CHANGELOG_VERSION);
        if (needCl) {
            openChangelog();
        }
    } catch (e) {}
}

function logout() {
    if (typeof isLocalProfile === "function" && isLocalProfile()) {
        setSession(null);
        currentUser = null;
        try {
            localStorage.removeItem(AUTH_SESSION_KEY);
        } catch (e) {}
        
        try { clearLocalAppSettingsCache(); } catch (e) {}
        if (typeof resetToDefaultAppData === "function") resetToDefaultAppData();
        showAuthScreen();
        const chip = document.getElementById("profile-chip");
        if (chip) chip.classList.add("hidden");
        showToast("Logged out (local account)", "info");
        return;
    }
    supabaseSignOut();
}

function openProfileMenu() {
    const existing = document.getElementById("profile-menu");
    if (existing) {
        existing.remove();
        return;
    }
    const chip = document.getElementById("profile-chip");
    if (!chip) return;

    function renderMenu(displayName, syncLabel, syncToast) {
        const menu = document.createElement("div");
        menu.id = "profile-menu";
        menu.className = "profile-menu";
        const rect = chip.getBoundingClientRect();
        menu.style.top = rect.bottom + 8 + "px";
        menu.style.left = Math.max(8, rect.left) + "px";
        menu.innerHTML =
            '<button type="button" data-act="user">Signed in as <strong>' + displayName + '</strong></button>' +
            '<button type="button" data-act="cloud">' + syncLabel + '</button>' +
            '<button type="button" data-act="switch">⇄ Switch or merge account</button>' +
            '<button type="button" data-act="logout">Log out</button>';
        menu.addEventListener("click", (e) => {
            const action = e.target.closest("[data-act]")?.dataset.act;
            if (action === "logout") {
                menu.remove();
                logout();
            } else if (action === "switch") {
                menu.remove();
                openAccountSwitcher();
            } else if (action === "cloud") {
                showToast(syncToast, "info");
            }
        });
        document.body.appendChild(menu);
        setTimeout(() => {
            const closer = (ev) => {
                if (!menu.contains(ev.target) && ev.target !== chip) {
                    menu.remove();
                    document.removeEventListener("click", closer);
                }
            };
            document.addEventListener("click", closer);
        }, 0);
    }

    if (isLocalProfile()) {
        const s = getSession();
        const name = (s && s.username) || currentUser || "local";
        renderMenu(
            name,
            "💾 Sync: Local file (offline)",
            "Your data is saved on this PC in C:\\Momento\\users.json, not the cloud."
        );
        return;
    }

    let userEmail = currentUser || "?";
    if (supabaseClient && supabaseClient.auth) {
        supabaseClient.auth.getUser().then(({ data: { user } }) => {
            if (user && user.email) userEmail = user.email;
            renderMenu(userEmail, "☁ Sync: Supabase (Google)", "Your data is securely synced via Supabase cloud storage.");
        }).catch(() => {
            renderMenu(userEmail, "☁ Sync: Supabase (Google)", "Your data is securely synced via Supabase cloud storage.");
        });
    } else {
        renderMenu(userEmail, "☁ Sync: Supabase (Google)", "Your data is securely synced via Supabase cloud storage.");
    }
}

async function bootstrapAuth() {
    initAuthUI();

    const localSession = typeof getSession === "function" ? getSession() : null;
    const hasLocalAccount = !!(localSession && localSession.username && localSession.cloud === false);

    if (hasLocalAccount) {
        currentUser = localSession.username;
        try { loadData(); } catch (e) { console.warn("[Bootstrap] local load failed", e); }
        try {
            
            if (localSession.token) {
                try {
                    const base = (localStorage.getItem("MOMENTO_MUSIC_API") || sameOriginApiBase() || "http://127.0.0.1:8787").replace(/\/$/, "");
                    const res = await fetch(base + "/api/auth/data", {
                        method: "GET",
                        headers: { Authorization: "Bearer " + localSession.token },
                        signal: AbortSignal.timeout(3000),
                    });
                    if (res.ok) {
                        _remoteReady = true;
                        const body = await res.json().catch(() => null);
                        if (body && body.data) {
                            _serverHasData = isMeaningfulAppData(body.data);
                            _remoteReady = true;
                            loadData();
                            applyProfileData(body.data);
                            finishAuth();
                            showWelcomeBack();
                            return true;
                        }
                    } else if (res.status === 401) {
                        
                        console.warn("[Bootstrap] local token expired, using cached data");
                    }
                } catch (e) {
                    console.warn("[Bootstrap] local server data pull failed:", e.message || e);
                }
            }
            loadData();
            finishAuth();
            showWelcomeBack();
            return true;
        } catch (e) {
            console.error("[Bootstrap] local session restore failed", e);
        }
    }

    
    if (!supabaseClient) {
        for (let i = 0; i < 25 && !supabaseClient; i++) {
            await new Promise(r => setTimeout(r, 100));
            if (!supabaseClient) getSupabase();
        }
    }
    if (supabaseClient) {
        try {
            const { data: { session } } = await supabaseClient.auth.getSession();
            if (session) {
                currentUser = session.user.id;
                let { data: profileData, error: fetchError } = await supabaseClient
                    .from("profiles")
                    .select("app_data")
                    .eq("id", session.user.id)
                    .single();

                if (fetchError && fetchError.code === "PGRST116") {
                    const defaultAppData = getDefaultAppData();
                    const { error: insertError } = await supabaseClient
                        .from("profiles")
                        .insert([{
                            id: session.user.id,
                            email: session.user.email,
                            app_data: defaultAppData
                        }]);
                    if (insertError) {
                        console.error("[Bootstrap] Error creating new profile:", insertError.message);
                        showToast("Error creating profile: " + insertError.message, "error");
                        showAuthScreen();
                        return false;
                    }
                    _remoteReady = true;
                    applyProfileData(defaultAppData);
                } else if (fetchError) {
                    console.error("[Bootstrap] Error fetching profile:", fetchError.message);
                    if (isNetworkErrorLike(fetchError) || !navigator.onLine) {
                        
                        if (tryOfflineCloudProfile(true)) return true;
                    } else {
                        showToast("Error loading profile: " + fetchError.message, "error");
                    }
                    showAuthScreen();
                    return false;
                } else if (profileData) {
                    _serverHasData = isMeaningfulAppData(profileData.app_data);
                    _remoteReady = true;
                    loadData();
                    applyProfileData(profileData.app_data);
                }
                finishAuth();
                return true;
            }
        } catch (err) {
            console.error("[Bootstrap] Supabase session check failed:", err);
        }
    }

    if (tryOfflineCloudProfile()) return true;

    try { loadData(); } catch (e) { console.warn("[Bootstrap] guest load failed", e); }
    showAuthScreen();
    return false;
}

const CATEGORY_KEYWORDS = {
    "📚 Study/Work": [
        "school", "study", "revise", "revision", "class", "hw", "homework",
        "science", "maths", "math", "hindi", "exam", "read", "reading",
        "lecture", "notes", "flashcard", "anki", "assignment", "quiz",
        "mock", "past paper", "syllabus", "subject", "tutor", "tutorial", "focus block", "focus",
        "do work", "job", "office", "meeting", "email", "client", "project",
        "sprint", "coding", "code", "dev", "deploy", "deadline", "report",
        "presentation", "freelance", "business", "startup", "manager","complete work",
        "work block", "work focus", "work session", "work study", "work prep",
         "work task", "work project", "work assignment", "work meeting",
        "complete", "finish", "submit", "deliver", "review", "plan", "organize", "organise",
        "schedule", "prioritize", "prioritise", "research", "analyze", "analyse",
        "brainstorm", "collaborate", "teamwork", "strategy", "goal setting",
        "time management", "productivity", "efficiency", "optimization",
        "optimisation", "problem solving", "critical thinking",
        "decision making", "communication", "presentation skills",
        "public speaking", "negotiation", "conflict resolution",
        "leadership", "mentoring", "coaching"
    ],
    "🏃 Exercise": [
        "football", "exercise", "physical", "play down", "sport", "sports",
        "gym", "workout", "fitness", "cardio", "run", "running", "jog",
        "jogging", "walk", "walking", "swim", "swimming", "cycling",
        "yoga", "pilates", "hiit", "crossfit", "training", "weights",
        "lifting", "stretch", "stretching", "basketball", "tennis",
        "soccer", "volleyball", "hiking", "climbing", "martial arts",
        "boxing", "kickboxing", "dance", "aerobics", "zumba", "rowing",
        "elliptical", "skiing", "snowboarding", "surfing", "skateboarding",
        "rollerblading", "rock climbing", "kayaking", "canoeing",
        "paddleboarding", "archery", "fencing", "golf", "badminton",
        "table tennis", "squash", "racquetball"
    ],
    "🎮 Gaming/Relax": [
        "minecraft", "gaming", "game", "games", "relax", "relaxing", "tv",
        "do whatever", "free time", "wind down", "chill", "chilling",
        "you time", "hobby", "hobbies", "leisure", "nap", "rest",
        "youtube", "netflix", "movie", "music", "podcast", "reading for fun",
        "board games", "card games", "puzzles", "crafts", "drawing",
        "painting", "photography", "gardening", "cooking for fun",
        "baking", "knitting", "sewing", "scrapbooking", "journaling",
        "meditation", "mindfulness", "self-care", "spa day", "massage",
        "aromatherapy", "essential oils", "relaxation techniques",
        "stress relief", "mental health break"
    ],
    "🍔 Food": [
        "food", "dinner", "lunch", "breakfast", "eat", "eating", "snack",
        "meal", "cook", "cooking", "brunch", "supper", "takeaway", "takeout",
        "mcdonalds", "kfc", "burger", "pizza", "sushi", "pasta", "salad",
        "sandwich", "taco", "burrito", "noodles", "ramen", "curry", "stir fry",
        "grill", "barbecue", "bbq", "roast", "bake", "fry", "steam",
        "microwave", "oven", "pantry", "grocery shopping"
    ],
    "🌅 Morning/Routine": [
        "morning routine", "morning", "wake up", "get ready", "shower",
        "brush", "routine", "get up", "prepare", "start day", "morning prep", "morning ritual", "morning habits",
        "morning exercise", "morning meditation", "morning journaling",
        "morning reading", "morning planning", "morning review",
        "morning reflection", "morning gratitude", "morning affirmations",
        "morning visualization", "morning stretching", "morning yoga",
        "morning walk", "morning run", "morning workout"
    ],
    "😴 Rest": [
        "sleep", "nap", "rest", "bed", "bedtime", "zzz", "sleep 😴",
        "night", "dream", "relax", "unwind", "recharge", "power nap",
        "sleep hygiene", "sleep schedule", "sleep routine", "sleep tracker",
        "sleep quality", "sleep deprivation", "insomnia", "circadian rhythm",
        "REM sleep", "deep sleep", "light sleep", "sleep cycle", "sleep study",
        "sleep disorder", "sleep apnea", "snoring", "restful sleep",
        "sleep environment", "sleep comfort", "sleep position"
    ]
};

let data = {
    schedules: {},
    notes: {},
    presets: {},
    currentDay: getTodayIndex(),
    appliedRoutine: "Custom",
    lastResetWeek: getWeekIdentifier(),
    notificationsEnabled: true,
    theme: { color: "#6c5ce7", hover: "#5b4cc4", alpha: "rgba(108, 92, 231, 0.25)" },
    xp: 0,
    streak: 0,
    lastCompletedDate: null,
    totalTasksCompleted: 0,
    todos: [],
    calendarEvents: [],
    focusLog: {},
    questStats: {}, recurringRoutine: null,
    todoSlotBonus: 0,
    customRankTitle: "",
    profileFlair: "",
    themeAliases: {},
    rewardsUnlocked: [],
    preferredChime: "default",
    sfxEnabled: true,
    levelUpSoundEnabled: true,
    confettiEnabled: true,
    activeCosmetics: [],
    widgetLayout: {}
};

let currentActiveTaskName = null;
let draggedRowIndex = null;
let scratchPresetData = {};
let activeBuilderDay = "Monday";

document.addEventListener("DOMContentLoaded", async () => {
    try { sessionStorage.removeItem(AI_CONTEXT_KEY); } catch (e) {}
    updateAiContextUi();

    const sidebar = document.getElementById("preset-sidebar");
    const arrow = document.getElementById("sidebar-arrow");
    setInterval(() => {
        if (document.body.classList.contains("auth-locked")) return;
        updateClock();
        updateActiveTask();
        updateNextTask();
    }, 1000);

    document.getElementById("music-quick-open")?.addEventListener("click", openMusicPage);
    document.getElementById("np-music-open")?.addEventListener("click", openMusicPage);

    try { populatePresetMenus(); } catch (e) {}
    try { renderPresetsManager(); } catch (e) {}

    await bootstrapAuth();
});

function generateFilledWeek() {
    const filledWeek = {};

    const weekdayTemplate = [
        { title: "Morning Routine & Coffee", start: "08:00", end: "09:00", tag: "Health", completed: false },
        { title: "Deep Work Focus Block", start: "09:30", end: "12:00", tag: "Work", completed: false },
        { title: "Lunch Break", start: "12:00", end: "13:00", tag: "General", completed: false },
        { title: "Projects & Meetings", start: "13:30", end: "16:30", tag: "Work", completed: false },
        { title: "Evening Review & Reset", start: "18:00", end: "19:00", tag: "Personal", completed: false }
    ];

    const weekendTemplate = [
        { title: "Morning Workout & Breakfast", start: "09:00", end: "10:30", tag: "Health", completed: false },
        { title: "Hobbies & Personal Time", start: "11:00", end: "14:00", tag: "Personal", completed: false },
        { title: "Social & Chill Time", start: "16:00", end: "19:00", tag: "General", completed: false }
    ];

    DAYS.forEach(day => {
        const isWeekend = (day === "Saturday" || day === "Sunday");
        const template = isWeekend ? weekendTemplate : weekdayTemplate;

        filledWeek[day] = template.map((task, index) => ({
            id: `block_${day.slice(0, 3)}_${Date.now()}_${index}`,
            task: task.title,
            start: task.start,
            end: task.end,
            completed: task.completed
        }));
    });

    return filledWeek;
}

function deepClone(obj) { return JSON.parse(JSON.stringify(obj)); }

function getTodayIndex() {
    const day = new Date().getDay();
    return day === 0 ? 6 : day - 1;
}

function timeToMinutes(time) {
    if (!time || !time.includes(":")) return 99999;
    const [hours, minutes] = time.split(":").map(Number);
    return hours * 60 + minutes;
}

function getWeekIdentifier() {
    const now = new Date();
    const d = new Date(Date.UTC(now.getFullYear(), now.getMonth(), now.getDate()));
    const dayNum = d.getUTCDay() || 7;
    d.setUTCDate(d.getUTCDate() + 4 - dayNum);
    const yearStart = new Date(Date.UTC(d.getUTCFullYear(), 0, 1));
    return `${d.getUTCFullYear()}-W${Math.ceil((((d - yearStart) / 86400000) + 1) / 7)}`;
}

function ensureDayClaims() {
    if (!data.dayClaims || typeof data.dayClaims !== "object") data.dayClaims = {};
    return data.dayClaims;
}

function getDateKeyForScheduleDay(dayName) {
    const dayIdx = DAYS.indexOf(dayName);
    if (dayIdx < 0) return null;
    const todayIdx = typeof getTodayIndex === "function" ? getTodayIndex() : 0;
    const d = new Date();
    d.setHours(12, 0, 0, 0);
    d.setDate(d.getDate() + (dayIdx - todayIdx));
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, "0");
    const day = String(d.getDate()).padStart(2, "0");
    return y + "-" + m + "-" + day;
}

function getDayClaimRecord(dayName) {
    const key = getDateKeyForScheduleDay(dayName);
    if (!key) return null;
    const store = ensureDayClaims();
    if (!store[key] || typeof store[key] !== "object") {
        store[key] = { slots: {}, full: false };
    }
    if (!store[key].slots || typeof store[key].slots !== "object") store[key].slots = {};
    return store[key];
}

function isDayFullyClaimed(dayName) {
    const rec = getDayClaimRecord(dayName);
    return !!(rec && rec.full);
}

function isSlotClaimed(dayName, slotIndex) {
    if (isDayFullyClaimed(dayName)) return true;
    const rec = getDayClaimRecord(dayName);
    if (!rec) return false;
    return !!rec.slots[String(slotIndex)];
}

function markSlotClaimed(dayName, slotIndex) {
    const rec = getDayClaimRecord(dayName);
    if (!rec) return;
    rec.slots[String(slotIndex)] = true;
    try {
        const tasks = (data.schedules && data.schedules[dayName]) || [];
        const rewardable = [];
        for (let i = 0; i < tasks.length; i++) {
            if (tasks[i] && !tasks[i].isSleep) rewardable.push(i);
        }
        if (rewardable.length > 0 && rewardable.every(function (i) { return !!rec.slots[String(i)]; })) {
            rec.full = true;
        }
    } catch (e) {}
}

function canRollCrateKeyForBlock(dayName, slotIndex) {
    if (isDayFullyClaimed(dayName)) return false;
    if (isSlotClaimed(dayName, slotIndex)) return false;
    return true;
}

function detectCategory(taskText) {
    if (!taskText) return "📌 General";
    const lower = taskText.toLowerCase();
    for (const [cat, keywords] of Object.entries(CATEGORY_KEYWORDS)) {
        if (keywords.some(kw => lower.includes(kw))) return cat;
    }
    return "📌 General";
}

function changeDay(amount) {
    data.currentDay += amount;
    if (data.currentDay < 0) data.currentDay = 6;
    if (data.currentDay > 6) data.currentDay = 0;
    renderCurrentDay();
}

function goToToday() {
    data.currentDay = getTodayIndex();
    renderCurrentDay();
}

function copyCurrentDayTo() {
    const sourceDay = DAYS[data.currentDay];
    const label = document.getElementById("copy-day-source-label");
    if (label) label.textContent = `Copy schedule from ${sourceDay} to:`;
    const grid = document.getElementById("copy-day-grid");
    if (grid) {
        grid.innerHTML = DAYS.map(d => {
            if (d === sourceDay) {
                return `<button type="button" class="btn-secondary btn-sm copy-day-btn" disabled title="Same day">${d} (current)</button>`;
            }
            return `<button type="button" class="btn-primary btn-sm copy-day-btn" onclick="confirmCopyDayTo('${d}')">${d}</button>`;
        }).join("");
    }
    const modal = document.getElementById("copy-day-modal");
    if (modal) modal.classList.remove("hidden");
}

function closeCopyDayModal() {
    const modal = document.getElementById("copy-day-modal");
    if (modal) modal.classList.add("hidden");
}

function confirmCopyDayTo(targetDay) {
    const sourceDay = DAYS[data.currentDay];
    if (!targetDay || targetDay === sourceDay) return;
    if (!DAYS.includes(targetDay)) return;
    data.schedules[targetDay] = deepClone(data.schedules[sourceDay]);
    saveData();
    closeCopyDayModal();
    showSavedMessage(`✓ Copied ${sourceDay} schedule to ${targetDay}!`);
    renderWeeklyAnalytics();
}
window.closeCopyDayModal = closeCopyDayModal;
window.confirmCopyDayTo = confirmCopyDayTo;

function uncheckAllBlocksForNewWeek() {
    let cleared = 0;
    DAYS.forEach((day) => {
        const blocks = data.schedules && data.schedules[day];
        if (!Array.isArray(blocks)) return;
        blocks.forEach((blk) => {
            if (!blk) return;
            if (blk.completed) cleared++;
            blk.completed = false;
            blk.xpAwarded = false;
            blk.xpAmount = 0;
            blk.keyGenerated = false;
        });
    });
    if (data.dayClaims && typeof data.dayClaims === "object") {
        Object.keys(data.dayClaims).forEach((k) => {
            const rec = data.dayClaims[k];
            if (rec && typeof rec === "object") {
                rec.full = false;
                rec.slots = {};
            }
        });
    }
    return cleared;
}

function checkAutoWeeklyReset() {
    const currentWeek = getWeekIdentifier();
    if (!data.lastResetWeek) {
        data.lastResetWeek = currentWeek;
        saveData();
        return;
    }
    if (data.lastResetWeek === currentWeek) return;

    const cleared = uncheckAllBlocksForNewWeek();
    data.lastResetWeek = currentWeek;
    saveData();
    if (data.recurringRoutine && data.presets && data.presets[data.recurringRoutine]) {
        const name = data.recurringRoutine;
        DAYS.forEach(function (d) { writePresetToDay(d, name, "whole", false); });
        saveData();
        renderCurrentDay();
    }
    if (cleared > 0) {
        setTimeout(() => {
            if (typeof showToast === "function") {
                showToast("🗓️ New week — " + cleared + " completed block(s) reset. XP kept.", "info");
            }
        }, 1000);
    }
    if (data.recurringRoutine && data.presets && data.presets[data.recurringRoutine]) {
        setTimeout(() => {
            if (typeof showToast === "function") {
                showToast("🔁 Recurring routine \"" + data.recurringRoutine + "\" applied to this week.", "info");
            }
        }, 1200);
    }
}

function convertPreset(preset) {
    const converted = {};
    DAYS.forEach(day => {
        converted[day] = (preset[day] || []).map(item => ({
            start: item.start,
            end: item.end,
            task: item.activity || "",
            completed: false
        }));
    });
    return converted;
}

function applyAppDataObject(parsed) {
    const defaults = getDefaultAppData();
    data.savedAt = Number(parsed.savedAt) || 0;
    data.schedules = parsed.schedules || {};
    data.notes = parsed.notes || {};
    data.presets = parsed.presets || {};
    data.currentDay = getTodayIndex();
    data.appliedRoutine = parsed.appliedRoutine || "Custom";
    data.lastResetWeek = parsed.lastResetWeek || getWeekIdentifier();
    data.notificationsEnabled = parsed.notificationsEnabled !== undefined ? !!parsed.notificationsEnabled : true;
    data.theme = parsed.theme || defaults.theme;
    data.xp = parsed.xp || 0;
    data.streak = parsed.streak || 0;
    data.lastCompletedDate = parsed.lastCompletedDate || null;
    data.totalTasksCompleted = parsed.totalTasksCompleted || 0;
    data.todos = Array.isArray(parsed.todos) ? parsed.todos : [];
        data.focusLog = (parsed.focusLog && typeof parsed.focusLog === "object") ? parsed.focusLog : {};
        data.questStats = (parsed.questStats && typeof parsed.questStats === "object") ? parsed.questStats : {};
        data.todoSlotBonus = Number(parsed.todoSlotBonus) || 0;
        data.customRankTitle = parsed.customRankTitle || "";
        data.profileFlair = parsed.profileFlair || "";
        data.themeAliases = (parsed.themeAliases && typeof parsed.themeAliases === "object") ? parsed.themeAliases : {};
        data.calendarEvents = Array.isArray(parsed.calendarEvents) ? parsed.calendarEvents : [];
        data.dismissedMissedEvents = Array.isArray(parsed.dismissedMissedEvents) ? parsed.dismissedMissedEvents : (data.dismissedMissedEvents || []);
        data.missedEventAnswers = (parsed.missedEventAnswers && typeof parsed.missedEventAnswers === "object") ? parsed.missedEventAnswers : (data.missedEventAnswers || {});
        if (parsed.sfxEnabled !== undefined) data.sfxEnabled = !!parsed.sfxEnabled;
        if (parsed.levelUpSoundEnabled !== undefined) data.levelUpSoundEnabled = !!parsed.levelUpSoundEnabled;
        if (parsed.confettiEnabled !== undefined) data.confettiEnabled = !!parsed.confettiEnabled;
        data.activeCosmetics = Array.isArray(parsed.activeCosmetics) ? parsed.activeCosmetics : [];
        data.crateKeys = Number(parsed.crateKeys) || 0;
        if (!data.dayClaims || typeof data.dayClaims !== "object") data.dayClaims = (parsed.dayClaims && typeof parsed.dayClaims === "object") ? parsed.dayClaims : {};
        data.cratesOpened = Number(parsed.cratesOpened) || 0;
        data.crateHistory = Array.isArray(parsed.crateHistory) ? parsed.crateHistory : [];
        data.boosterInventory = Array.isArray(parsed.boosterInventory) ? parsed.boosterInventory : [];
        data.activeBooster = parsed.activeBooster || null;
        data.crateUnlocks = Array.isArray(parsed.crateUnlocks) ? parsed.crateUnlocks : [];
        data.recurringRoutine = (typeof parsed.recurringRoutine === "string" && parsed.recurringRoutine) ? parsed.recurringRoutine : null;
        data.completionLog = (parsed.completionLog && typeof parsed.completionLog === "object") ? parsed.completionLog : {};
    let ct = (parsed.clockTheme && typeof parsed.clockTheme === "string") ? parsed.clockTheme : null;
    if (!ct) { try { ct = localStorage.getItem("MOMENTO_CLOCK_THEME"); } catch (e) {} }
    data.clockTheme = ct || defaults.clockTheme || "plain";
    let cf = (parsed.clockFormat === "24" || parsed.clockFormat === "12") ? parsed.clockFormat : null;
    if (!cf) { try { cf = localStorage.getItem("MOMENTO_CLOCK_FORMAT"); } catch (e) {} }
    data.clockFormat = (cf === "24" || cf === "12") ? cf : (defaults.clockFormat || "12");

        data.widgetLayout = (parsed.widgetLayout && typeof parsed.widgetLayout === 'object') ? parsed.widgetLayout : {};
    data.rewardsUnlocked = Array.isArray(parsed.rewardsUnlocked) ? parsed.rewardsUnlocked : [];
    data.themeId = parsed.themeId || "purple";
    data.preferredChime = parsed.preferredChime || "default";
    data.hiddenBuiltInPresets = Array.isArray(parsed.hiddenBuiltInPresets)
        ? parsed.hiddenBuiltInPresets
        : [];
    if (parsed.personalization && typeof parsed.personalization === "object") {
        data.personalization = {
            status: parsed.personalization.status || "pending",
            version: parsed.personalization.version || 1,
            answers: (parsed.personalization.answers && typeof parsed.personalization.answers === "object")
                ? parsed.personalization.answers
                : {}
        };
    } else if (!data.personalization) {
        data.personalization = { status: "pending", version: 1, answers: {} };
    }
    if (parsed.quests && typeof parsed.quests === "object") {
        data.quests = {
            daily: Array.isArray(parsed.quests.daily) ? parsed.quests.daily : [],
            weekly: Array.isArray(parsed.quests.weekly) ? parsed.quests.weekly : [],
            lastDailyRoll: parsed.quests.lastDailyRoll || "",
            lastWeeklyRoll: parsed.quests.lastWeeklyRoll || ""
        };
    } else if (!data.quests || typeof data.quests !== "object") {
        data.quests = { daily: [], weekly: [], lastDailyRoll: "", lastWeeklyRoll: "" };
    }

    try {
        const ls = localStorage.getItem("MOMENTO_PERSONALIZATION_STATUS");
        if ((ls === "completed" || ls === "declined") && data.personalization.status === "pending") {
            data.personalization.status = ls;
        }
        if (data.personalization.status === "completed" || data.personalization.status === "declined") {
            localStorage.setItem("MOMENTO_PERSONALIZATION_STATUS", data.personalization.status);
        }
    } catch (e) {}
    try { adoptAccountAppSettings(parsed.appSettings); } catch (e) { console.warn("[settings] adopt failed", e); }
}

function resetToDefaultAppData() {
    applyAppDataObject(getDefaultAppData());
}

function loadData() {
    let loadedOk = false;
    try {
        if (currentUser) {
            const key = "momento_user_data_" + currentUser;
            const profileKey = profileStorageKey(currentUser);
            let saved = localStorage.getItem(key) || localStorage.getItem(profileKey);
            if (saved) {
                const parsed = JSON.parse(saved);
                applyAppDataObject(typeof mergeAppData === "function" ? mergeAppData(data, parsed) : parsed);
                loadedOk = true;
            } else {
                if (!isMeaningfulAppData(data)) resetToDefaultAppData();
                loadedOk = false;
            }
        } else {
            const saved = localStorage.getItem(STORAGE_KEY);
            if (saved) {
                const parsed = JSON.parse(saved);
                applyAppDataObject(typeof mergeAppData === "function" ? mergeAppData(data, parsed) : parsed);
                loadedOk = true;
            } else {
                if (!isMeaningfulAppData(data)) resetToDefaultAppData();
                loadedOk = false;
            }
        }
    } catch (error) {
        console.error("Could not load Momento data:", error);
        if (!isMeaningfulAppData(data)) resetToDefaultAppData();
        loadedOk = false;
    }
    try { if (typeof syncRewardsToLevel === "function") syncRewardsToLevel(); } catch (e) {}

    syncBuiltInPresets();

    ensureDays();
    try {
        if (typeof buildClockShell === "function") {
            buildClockShell(data.clockTheme || "plain");
            _lastFlapTime = "";
            if (typeof updateClock === "function") updateClock();
        }
    } catch (e) {}
    if (loadedOk) {
        try { saveData(true); } catch (e) {}
    }
}

let _saveQueue = Promise.resolve();
let _saveQueued = 0;
let _serverHasData = false;
let _remoteReady = false;

function withTimeout(promise, ms, label) {
    let timer = 0;
    const limit = new Promise(function (_, reject) {
        timer = setTimeout(function () { reject(new Error(label + " timed out after " + ms + "ms")); }, ms);
    });
    return Promise.race([Promise.resolve(promise), limit]).finally(function () { clearTimeout(timer); });
}

function enqueueRemoteSave(task) {
    _saveQueued++;
    _saveQueue = _saveQueue.then(() => task()).catch((e) => {
        console.warn("[saveData] queued save failed:", e && e.message ? e.message : e);
    }).then(() => {
        _saveQueued = Math.max(0, _saveQueued - 1);
    });
    return _saveQueue;
}

const REMOTE_SAVE_DEBOUNCE_MS = 1200;
let _remoteSaveTimer = 0;
let _remoteSavePending = null;
let _remoteSaveRetryCount = 0;
let _remoteSaveRetryTimer = 0;
let _lastCloudErrorToast = 0;

function isTransientSyncError(msg) {
    const s = String(msg || "").toLowerCase();
    return /statement timeout|canceling statement|deadlock|too many connections|connection reset|socket hang up|overload|service unavailable|try again|timeout|timed out|pg_canceled|57p01|53300/.test(s);
}

function showSyncErrorToast(msg) {
    const now = Date.now();
    if (now - _lastCloudErrorToast < 30000) return;
    _lastCloudErrorToast = now;
    try { showToast("Failed to sync to cloud: " + msg, "error"); } catch (e) {}
}

function scheduleRemoteSave(kind, snapshot) {
    _remoteSavePending = { kind: kind, snapshot: snapshot };
    if (_remoteSaveTimer) clearTimeout(_remoteSaveTimer);
    _remoteSaveTimer = setTimeout(flushRemoteSave, REMOTE_SAVE_DEBOUNCE_MS);
}

function flushRemoteSave() {
    _remoteSaveTimer = 0;
    const job = _remoteSavePending;
    if (!job) return;
    _remoteSavePending = null;
    enqueueRemoteSave(async () => { await runRemoteSave(job.kind, job.snapshot); });
}

function flushRemoteSaveNow() {
    if (!_remoteSaveTimer) return;
    clearTimeout(_remoteSaveTimer);
    flushRemoteSave();
}
document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "hidden") flushRemoteSaveNow();
});
window.addEventListener("pagehide", flushRemoteSaveNow);

function scheduleRemoteRetry(kind, snapshot) {
    if (_remoteSaveRetryTimer) clearTimeout(_remoteSaveRetryTimer);
    _remoteSaveRetryCount++;
    if (_remoteSaveRetryCount > 4) {
        _remoteSaveRetryCount = 0;
        return;
    }
    const delay = Math.min(60000, 3000 * Math.pow(2, _remoteSaveRetryCount));
    _remoteSaveRetryTimer = setTimeout(function () {
        _remoteSaveRetryTimer = 0;
        enqueueRemoteSave(async () => { await runRemoteSave(kind, snapshot); });
    }, delay);
}

function getSessionToken() {
    try {
        const s = getSession();
        return (s && s.token) || "";
    } catch (e) { return ""; }
}

async function runRemoteSave(kind, snapshot) {
    if (kind === "local") {
        try {
            const base = (localStorage.getItem("MOMENTO_MUSIC_API") || sameOriginApiBase() || "http://127.0.0.1:8787").replace(/\/$/, "");
            const res = await fetch(base + "/api/auth/data", {
                method: "PUT",
                headers: { "Content-Type": "application/json", "Authorization": "Bearer " + getSessionToken() },
                body: JSON.stringify({ data: snapshot }),
                signal: AbortSignal.timeout(8000),
            });
            if (!res.ok) {
                const errBody = await res.json().catch(() => ({}));
                console.warn("[saveData] local file sync failed:", res.status, errBody);
            } else {
                _serverHasData = isMeaningfulAppData(snapshot);
                console.log("[saveData] Data saved to local users.json");
            }
        } catch (e) {
            console.warn("[saveData] local server unreachable, kept browser storage only:", e.message || e);
        }
        return;
    }

    try {
        const _t0 = performance.now();
        const _kb = Math.round(JSON.stringify(snapshot).length / 1024);
        console.log("[saveData] cloud write starting, " + _kb + " KB");
        if (_kb > 1024) {
            const biggest = Object.entries(snapshot).map(function (kv) {
                return [kv[0], Math.round(JSON.stringify(kv[1]).length / 1024) + " KB"];
            }).sort(function (a, b) { return parseInt(b[1], 10) - parseInt(a[1], 10); }).slice(0, 5);
            console.warn("[saveData] biggest parts of your data:", biggest);
        }
        const { error: supabaseError } = await withTimeout(
            supabaseClient.from("profiles").update({ app_data: snapshot }).eq("id", currentUser),
            20000, "cloud save");

        if (supabaseError) {
            const msg = String(supabaseError.message || supabaseError);
            if (isNetworkErrorLike(msg) || navigator.onLine === false) {
                window._cloudSyncPending = true;
                console.warn("[saveData] offline, cloud sync deferred");
                return;
            }
            if (isTransientSyncError(msg)) {
                window._cloudSyncPending = true;
                console.warn("[saveData] cloud busy, retrying:", msg);
                scheduleRemoteRetry("cloud", snapshot);
                return;
            }
            console.error("[saveData] Supabase update error:", msg);
            showSyncErrorToast(msg);
            return;
        }
        console.log("[saveData] cloud write finished in " + Math.round(performance.now() - _t0) + " ms");
        _serverHasData = isMeaningfulAppData(snapshot);
        window._cloudSyncPending = false;
        _remoteSaveRetryCount = 0;
        console.log("[saveData] Data synced to Supabase successfully.");
    } catch (e) {
        const msg = String((e && e.message) || e);
        if (isNetworkErrorLike(msg) || navigator.onLine === false) {
            window._cloudSyncPending = true;
            console.warn("[saveData] offline, cloud sync deferred", msg);
            return;
        }
        if (isTransientSyncError(msg) || /timed out/i.test(msg)) {
            window._cloudSyncPending = true;
            console.warn("[saveData] cloud busy, retrying:", msg);
            scheduleRemoteRetry("cloud", snapshot);
            return;
        }
        console.error("[saveData] Could not save Momento data:", e);
        showSyncErrorToast(msg);
    }
}

function shouldSkipRemoteSave(payloadObj) {
    if (!_remoteReady) { console.warn("[saveData] server copy not read yet, cloud write skipped"); return true; }
    if (!_serverHasData) return false;
    if (isMeaningfulAppData(payloadObj)) return false;
    console.warn("[saveData] skipped remote save: payload had no user data");
    return true;
}

async function saveData(isLoad) {
    try {
        const storeKey = currentUser ? ("momento_user_data_" + currentUser) : STORAGE_KEY;
        if (!isMeaningfulAppData(data)) {
            let prev = null;
            try { prev = localStorage.getItem(storeKey); } catch (e) {}
            if (prev && isMeaningfulAppData(JSON.parse(prev))) {
                console.warn("[saveData] refused to overwrite saved data with an empty payload");
                return;
            }
        }
        if (isLoad !== true) data.savedAt = Date.now();
        ["crateUnlocks", "activeCosmetics", "rewardsUnlocked", "dismissedMissedEvents"].forEach(function (k) {
            if (Array.isArray(data[k])) data[k] = Array.from(new Set(data[k]));
        });
        if (Array.isArray(data.crateHistory) && data.crateHistory.length > 300) data.crateHistory = data.crateHistory.slice(-300);
        if (Array.isArray(data.dismissedMissedEvents) && data.dismissedMissedEvents.length > 500) data.dismissedMissedEvents = data.dismissedMissedEvents.slice(-500);
        const payload = JSON.stringify(data);

        if (currentUser) {
            
            try {
                localStorage.setItem("momento_user_data_" + currentUser, payload);
                localStorage.setItem(profileStorageKey(currentUser), payload);
            } catch (e) {}
        } else {
            
            localStorage.setItem(STORAGE_KEY, payload);
        }

        
        if (typeof isLocalProfile === "function" && isLocalProfile()) {
            const session = getSession();
            if (session && session.token) {
                if (shouldSkipRemoteSave(data)) return;
                scheduleRemoteSave("local", JSON.parse(payload));
            }
            return;
        }

        
        if (currentUser && !supabaseClient) console.warn("[saveData] Supabase not ready yet, cloud save pending");
        if (currentUser && supabaseClient) {
            try { localStorage.setItem("momento_last_cloud_user", currentUser); } catch (e) {}
            if (shouldSkipRemoteSave(data)) return;
            scheduleRemoteSave("cloud", JSON.parse(payload));
        }
    } catch (error) {
        if (isNetworkErrorLike(error) || navigator.onLine === false) {
            window._cloudSyncPending = true;
            console.warn("[saveData] offline, cloud sync deferred", error && error.message);
            return;
        }
        console.error("[saveData] Could not save Momento data:", error);
        try { showToast("Failed to save data.", "error"); } catch (e) {}
    }
}

function dedupeBlockEntries(list) {
    if (!Array.isArray(list)) return list;
    const seen = new Set();
    const out = [];
    list.forEach(item => {
        if (!item) return;
        const key = "b:" + (item.start || "") + "|" + (item.end || "") + "|" +
            (item.task || item.activity || "") + "|" + (item.completed ? 1 : 0) + "|" + (item.isSleep ? 1 : 0);
        if (seen.has(key)) return;
        seen.add(key);
        out.push(item);
    });
    return out;
}

function sanitiseScheduleData() {
    let changed = false;
    try {
        DAYS.forEach(day => {
            const list = data.schedules && data.schedules[day];
            if (!Array.isArray(list)) return;
            const clean = dedupeBlockEntries(list);
            if (clean.length !== list.length) { data.schedules[day] = clean; changed = true; }
        });
        Object.keys(data.presets || {}).forEach(name => {
            const preset = data.presets[name];
            if (!preset || typeof preset !== "object") return;
            DAYS.forEach(day => {
                const list = preset[day];
                if (!Array.isArray(list)) return;
                const clean = dedupeBlockEntries(list);
                if (clean.length !== list.length) { preset[day] = clean; changed = true; }
            });
        });
    } catch (e) {}
    return changed;
}

function ensureDays() {
    try { ensurePersonalizationShape(); } catch (e) {}
    DAYS.forEach(day => {
        if (!Array.isArray(data.schedules[day])) data.schedules[day] = [];
        if (typeof data.notes[day] !== "string") data.notes[day] = "";
    });
    try { sanitiseScheduleData(); } catch (e) {}
}

const THEME_CATALOG = [
    { id: "purple", name: "Purple", color: "#6c5ce7", hover: "#5b4cc4", alpha: "rgba(108,92,231,0.25)",
      bg: "#120f1d", card: "#1a1528", border: "#2d2250", text: "#e2def8", muted: "#6e6a8a", unlocked: true },
    { id: "cyan", name: "Cyan", color: "#00cec9", hover: "#00b894", alpha: "rgba(0,206,201,0.25)",
      bg: "#0d1520", card: "#12202b", border: "#1a3540", text: "#e0f7f6", muted: "#5a8a88", rewardId: "theme_cyan" },
    { id: "coral", name: "Coral", color: "#ff7675", hover: "#d63031", alpha: "rgba(255,118,117,0.25)",
      bg: "#1a1014", card: "#24161c", border: "#3d2530", text: "#fce8e8", muted: "#8a6a6a", rewardId: "theme_coral" },
    { id: "amber", name: "Amber", color: "#e6a23c", hover: "#cf8a2e", alpha: "rgba(230,162,60,0.28)",
      bg: "#1a1610", card: "#241f14", border: "#3d3520", text: "#faf3e0", muted: "#8a7a5a", onAccent: "#1a1208", rewardId: "theme_amber" },
    { id: "green", name: "Green", color: "#00b894", hover: "#009432", alpha: "rgba(0,184,148,0.25)",
      bg: "#0d1814", card: "#12241e", border: "#1a3a30", text: "#e0f5ee", muted: "#5a8a7a", rewardId: "theme_green" },
    { id: "rose", name: "Rose", color: "#e84393", hover: "#c0306e", alpha: "rgba(232,67,147,0.25)",
      bg: "#180f16", card: "#22141e", border: "#3a2535", text: "#fce8f4", muted: "#8a5a78", rewardId: "theme_rose" },
    { id: "gold", name: "Gold", color: "#d4a017", hover: "#b8860b", alpha: "rgba(212,160,23,0.28)",
      bg: "#1a1608", card: "#242010", border: "#3d3520", text: "#faf6e0", muted: "#8a8050", onAccent: "#1a1200", rewardId: "theme_gold" },
    { id: "neon", name: "Neon", color: "#00cec9", hover: "#e84393", alpha: "rgba(0,206,201,0.3)",
      bg: "linear-gradient(160deg,#0a0a18 0%,#12122a 50%,#0e0a1c 100%)", card: "#12122a", border: "#2a2a50",
      text: "#e8e8ff", muted: "#6a6a9a", rewardId: "theme_neon",
      fx2: "#e84393", fx3: "#f9f871", fx4: "#6c5ce7", gradient: true },
    { id: "ocean", name: "Ocean", color: "#0984e3", hover: "#0652dd", alpha: "rgba(9,132,227,0.25)",
      bg: "#0a1220", card: "#101c30", border: "#1a3050", text: "#e0eefc", muted: "#5a7a9a", rewardId: "theme_ocean" },
    { id: "forest", name: "Forest", color: "#27ae60", hover: "#1e8449", alpha: "rgba(39,174,96,0.25)",
      bg: "#0c1610", card: "#14241a", border: "#1e3a28", text: "#e0f5e8", muted: "#5a8a6a", rewardId: "theme_forest" },
    { id: "midnight", name: "Midnight", color: "#5f27cd", hover: "#341f97", alpha: "rgba(95,39,205,0.3)",
      bg: "#080612", card: "#100e1c", border: "#1e1830", text: "#ddd6f0", muted: "#6a6288", rewardId: "theme_midnight" },
    { id: "sunset", name: "Sunset", color: "#e17055", hover: "#d35400", alpha: "rgba(225,112,85,0.3)",
      bg: "linear-gradient(160deg,#1a0e10 0%,#1a1210 50%,#141018 100%)", card: "#241816", border: "#3d2820",
      text: "#fceee8", muted: "#8a6a5a", rewardId: "theme_sunset", gradient: true },
    { id: "aurora", name: "Aurora", color: "#00cec9", hover: "#6c5ce7", alpha: "rgba(0,206,201,0.3)",
      bg: "linear-gradient(160deg,#0a1520 0%,#101028 50%,#0e1a18 100%)", card: "#121a28", border: "#1a3050",
      text: "#e0f8f6", muted: "#5a8a88", rewardId: "theme_aurora", gradient: true },
    { id: "candy", name: "Candy", color: "#fd79a8", hover: "#e84393", alpha: "rgba(253,121,168,0.3)",
      bg: "linear-gradient(160deg,#1a0e18 0%,#181028 50%,#1a1018 100%)", card: "#221428", border: "#3a2540",
      text: "#fce8f4", muted: "#8a5a78", rewardId: "theme_candy", gradient: true },
    
    { id: "ember", name: "Ember", color: "#ff5722", hover: "#e64a19", alpha: "rgba(255,87,34,0.35)",
      bg: "linear-gradient(145deg,#2a0a00 0%,#1a0505 40%,#0d0000 100%)", card: "#2c1208", border: "#5c2a10",
      text: "#ffe8d6", muted: "#a07050", rewardId: "theme_ember", gradient: true },
    { id: "glacier", name: "Glacier", color: "#81d4fa", hover: "#4fc3f7", alpha: "rgba(129,212,250,0.3)",
      bg: "linear-gradient(180deg,#0a1628 0%,#0e2038 50%,#061018 100%)", card: "#0f1e30", border: "#1a3a55",
      text: "#e3f6ff", muted: "#6a9ab0", rewardId: "theme_glacier", gradient: true },
    { id: "toxic", name: "Toxic", color: "#7cb342", hover: "#689f38", alpha: "rgba(124,179,66,0.30)",
      bg: "linear-gradient(160deg,#0a1400 0%,#0c1a08 45%,#051008 100%)", card: "#101c08", border: "#2a4010",
      text: "#e8f5d0", muted: "#8aaa60", onAccent: "#0a1400", rewardId: "theme_toxic", gradient: true },
    { id: "royal", name: "Royal", color: "#aa00ff", hover: "#7c00cc", alpha: "rgba(170,0,255,0.32)",
      bg: "radial-gradient(ellipse at 30% 20%,#2a0040 0%,#100018 55%,#080010 100%)", card: "#1a0028", border: "#4a0080",
      text: "#f5e6ff", muted: "#9a70b8", rewardId: "theme_royal", gradient: true },
    { id: "bloodmoon", name: "Blood Moon", color: "#c62828", hover: "#8e0000", alpha: "rgba(198,40,40,0.35)",
      bg: "linear-gradient(200deg,#1a0000 0%,#2a0808 35%,#0a0000 100%)", card: "#220808", border: "#5a1515",
      text: "#ffd6d6", muted: "#a06060", rewardId: "theme_bloodmoon", gradient: true },
    { id: "matrix", name: "Matrix", color: "#00c853", hover: "#00a844", alpha: "rgba(0,200,83,0.28)",
      bg: "#000a00", card: "#001400", border: "#003300",
      text: "#c8f7d4", muted: "#5cb86a", onAccent: "#001400", rewardId: "theme_matrix" },
    { id: "theme_crate_void", name: "Void Pulse", color: "#7c3aed", hover: "#5b21b6", alpha: "rgba(124,58,237,0.35)",
      bg: "linear-gradient(135deg,#0f0c29,#302b63,#24243e)", card: "#1a1535", border: "#4c1d95",
      text: "#ede9fe", muted: "#a78bfa", crateOnly: true, gradient: true },
    { id: "theme_crate_solar", name: "Solar Flare", color: "#f97316", hover: "#ea580c", alpha: "rgba(249,115,22,0.35)",
      bg: "linear-gradient(135deg,#431407,#7c2d12,#f97316)", card: "#2a1208", border: "#c2410c",
      text: "#ffedd5", muted: "#fdba74", crateOnly: true, gradient: true },
    { id: "theme_crate_nebula", name: "Nebula Drift", color: "#ec4899", hover: "#db2777", alpha: "rgba(236,72,153,0.35)",
      bg: "linear-gradient(135deg,#4c1d95,#db2777,#6366f1)", card: "#2a1030", border: "#9d174d",
      text: "#fce7f3", muted: "#f9a8d4", crateOnly: true, gradient: true },
    { id: "theme_crate_softcyan", name: "Soft Cyan", color: "#22d3ee", hover: "#06b6d4", alpha: "rgba(34,211,238,0.28)",
      bg: "#0a1520", card: "#0f1e2a", border: "#1a3a48", text: "#e0f7fa", muted: "#5a9aaa", crateOnly: true },
    { id: "theme_crate_softrose", name: "Soft Rose", color: "#fb7185", hover: "#f43f5e", alpha: "rgba(251,113,133,0.28)",
      bg: "#1a1014", card: "#24161c", border: "#3d2530", text: "#fce8ec", muted: "#8a6a72", crateOnly: true },
    { id: "theme_crate_softteal", name: "Soft Teal", color: "#2dd4bf", hover: "#14b8a6", alpha: "rgba(45,212,191,0.28)",
      bg: "#0a1614", card: "#0f221e", border: "#1a3a34", text: "#e0f5f2", muted: "#5a8a82", crateOnly: true },
    { id: "theme_crate_softsand", name: "Soft Sand", color: "#d2b48c", hover: "#c4a574", alpha: "rgba(210,180,140,0.28)",
      bg: "#16140e", card: "#1e1c14", border: "#3a3528", text: "#f5f0e6", muted: "#8a8070", crateOnly: true },

    { id: "theme_crate_aurora", name: "Aurora", color: "#34d399", hover: "#10b981", alpha: "rgba(52,211,153,0.32)",
      bg: "#071410", card: "#0c1f18", border: "#1a3d30", text: "#ecfdf5", muted: "#6ee7b7", crateOnly: true, gradient: true },
    { id: "theme_crate_cobalt", name: "Cobalt", color: "#3b82f6", hover: "#2563eb", alpha: "rgba(59,130,246,0.32)",
      bg: "#070c18", card: "#0c1424", border: "#1e3a5f", text: "#dbeafe", muted: "#60a5fa", crateOnly: true },
    { id: "theme_crate_orchid", name: "Orchid", color: "#c084fc", hover: "#a855f7", alpha: "rgba(192,132,252,0.32)",
      bg: "#120818", card: "#1a1024", border: "#3b1f5c", text: "#f3e8ff", muted: "#d8b4fe", crateOnly: true },
    { id: "theme_crate_emberglass", name: "Emberglass", color: "#fb923c", hover: "#f97316", alpha: "rgba(251,146,60,0.3)",
      bg: "#140c08", card: "#1f1410", border: "#4a2818", text: "#ffedd5", muted: "#fdba74", crateOnly: true, onAccent: "#1a0c04" },
    { id: "theme_crate_mintnight", name: "Mint Night", color: "#2dd4bf", hover: "#14b8a6", alpha: "rgba(45,212,191,0.28)",
      bg: "#061412", card: "#0c1e1c", border: "#1a3d38", text: "#ccfbf1", muted: "#5eead4", crateOnly: true },

    { id: "vaporwave", name: "Vaporwave", color: "#ff6ad5", hover: "#7b5cff", alpha: "rgba(255,106,213,0.3)",
      bg: "linear-gradient(160deg,#2b1055 0%,#4a1d6e 40%,#10243f 100%)", card: "#1c1030", border: "#4a2a70",
      text: "#ffe9fb", muted: "#b08ad0", rewardId: "theme_vaporwave",
      fx2: "#7b5cff", fx3: "#41e0ff", fx4: "#ff9ee0", gradient: true },
    { id: "cyberpunk", name: "Cyberpunk", color: "#f9f871", hover: "#00e5ff", alpha: "rgba(249,248,113,0.26)",
      bg: "linear-gradient(155deg,#0d0620 0%,#1a0938 45%,#04182e 100%)", card: "#160b2c", border: "#452070",
      text: "#f7f4ff", muted: "#9a8ac0", rewardId: "theme_cyberpunk",
      fx2: "#00e5ff", fx3: "#ff2e88", fx4: "#7b61ff", gradient: true },
    { id: "solar", name: "Solar", color: "#fb923c", hover: "#fbbf24", alpha: "rgba(251,146,60,0.3)",
      bg: "linear-gradient(155deg,#3b1204 0%,#7c2d12 40%,#b91c1c 100%)", card: "#2a1208", border: "#7c3a12",
      text: "#fff3e0", muted: "#d19a70", rewardId: "theme_solar",
      fx2: "#fbbf24", fx3: "#fb7185", fx4: "#f97316", gradient: true },
    { id: "lagoon", name: "Lagoon", color: "#2dd4bf", hover: "#3b82f6", alpha: "rgba(45,212,191,0.3)",
      bg: "linear-gradient(160deg,#04202a 0%,#0b2f4a 45%,#1b1a4a 100%)", card: "#0b2130", border: "#1a4a62",
      text: "#e6fbff", muted: "#7fb8c9", rewardId: "theme_lagoon",
      fx2: "#3b82f6", fx3: "#a78bfa", fx4: "#22d3ee", gradient: true },
    { id: "prism", name: "Prism", color: "#8b5cf6", hover: "#ec4899", alpha: "rgba(139,92,246,0.3)",
      bg: "conic-gradient(from 210deg at 50% 50%,#4c1d95,#1e3a8a,#0e7490,#047857,#a16207,#9d174d,#4c1d95)",
      card: "#17112e", border: "#4c3a7a",
      text: "#ffffff", muted: "#b9aee0", rewardId: "theme_prism",
      fx2: "#ec4899", fx3: "#22d3ee", fx4: "#facc15", gradient: true },
    { id: "molten", name: "Molten", color: "#f43f5e", hover: "#fb923c", alpha: "rgba(244,63,94,0.3)",
      bg: "linear-gradient(150deg,#3f0710 0%,#7c1d1d 35%,#b45309 100%)", card: "#280a12", border: "#7f1d1d",
      text: "#ffe4e6", muted: "#c78f8f", rewardId: "theme_molten",
      fx2: "#fb923c", fx3: "#facc15", fx4: "#e11d48", gradient: true },
    { id: "borealis", name: "Borealis", color: "#34d399", hover: "#22d3ee", alpha: "rgba(52,211,153,0.3)",
      bg: "linear-gradient(165deg,#04160f 0%,#063a3a 40%,#1e1b4b 100%)", card: "#08201c", border: "#155e52",
      text: "#e8fff6", muted: "#7fb8aa", rewardId: "theme_borealis",
      fx2: "#22d3ee", fx3: "#818cf8", fx4: "#a3e635", gradient: true },
    { id: "inferno", name: "Inferno", color: "#ef4444", hover: "#a855f7", alpha: "rgba(239,68,68,0.3)",
      bg: "radial-gradient(ellipse at 25% 15%,#7f1d1d 0%,#3b0764 55%,#0a0418 100%)", card: "#230d1e", border: "#6b2140",
      text: "#ffe8e8", muted: "#b88098", rewardId: "theme_inferno",
      fx2: "#a855f7", fx3: "#f97316", fx4: "#ec4899", gradient: true },
    { id: "arctic", name: "Arctic", color: "#7dd3fc", hover: "#c4b5fd", alpha: "rgba(125,211,252,0.28)",
      bg: "linear-gradient(160deg,#0b1226 0%,#152246 45%,#251a4d 100%)", card: "#101a38", border: "#2b3d70",
      text: "#eff6ff", muted: "#93a7d4", rewardId: "theme_arctic",
      fx2: "#c4b5fd", fx3: "#67e8f9", fx4: "#a5b4fc", gradient: true },
    { id: "solstice", name: "Solstice", color: "#f59e0b", hover: "#ef4444", alpha: "rgba(245,158,11,0.3)",
      bg: "linear-gradient(150deg,#2b1403 0%,#6b2808 40%,#3f0a2e 100%)", card: "#241006", border: "#7c3d10",
      text: "#fff7e8", muted: "#c99a6e", rewardId: "theme_solstice",
      fx2: "#ef4444", fx3: "#ec4899", fx4: "#fbbf24", gradient: true },

];

function isThemeUnlocked(theme) {
    if (!theme) return false;
    if (theme.id === "purple") return true;
    if (theme.crateOnly || String(theme.id || "").startsWith("theme_crate_")) {
        return typeof isCrateUnlocked === "function" && isCrateUnlocked(theme.id);
    }
    if (theme.rewardId) {
        const reward = (typeof REWARD_CATALOG !== "undefined")
            ? REWARD_CATALOG.find(r => r.id === theme.rewardId) : null;
        if (reward) {
            const info = getLevelInfo(data.xp || 0);
            return info.levelIndex >= reward.atLevel;
        }
        return hasReward(theme.rewardId);
    }
    return true;
}

function setThemeById(id) {
    const theme = THEME_CATALOG.find(t => t.id === id);
    if (!theme) return;
    if (!isThemeUnlocked(theme)) {
        if (theme.crateOnly || String(theme.id || "").startsWith("theme_crate_")) {
            alert(`🔒 "${theme.name}" is locked, only unlockable from crates.`);
        } else {
            alert(`🔒 "${theme.name}" is locked. Level up to unlock it!`);
        }
        return;
    }
    data.themeId = id;
    data.theme = { color: theme.color, hover: theme.hover, alpha: theme.alpha };
    applySavedTheme();
    saveData();
    renderThemeSwatches();
}

function setAccentColor(color, hover, alpha) {
    const match = THEME_CATALOG.find(t => t.color.toLowerCase() === (color||"").toLowerCase());
    if (match) { setThemeById(match.id); return; }
    data.theme = { color, hover, alpha };
    data.themeId = null;
    applySavedTheme();
    saveData();
}

function normalizeThemeColor(color, fallback) {
    let c = String(color == null ? "" : color).trim();
    if (!c) return fallback || "#6c5ce7";
    if (c.charAt(0) === "#") c = c.slice(1);
    if (c.length === 3) c = c.split("").map(ch => ch + ch).join("");
    if (!/^[0-9a-fA-F]{6}$/.test(c)) {
        const nums = c.match(/[\d.]+/g);
        if (nums && nums.length >= 3) {
            c = [0, 1, 2]
                .map(i => Math.max(0, Math.min(255, Math.round(Number(nums[i])))).toString(16).padStart(2, "0"))
                .join("");
        } else {
            return fallback || "#6c5ce7";
        }
    }
    return "#" + c.toLowerCase();
}

function themeColorToRgb(color) {
    const hex = normalizeThemeColor(color);
    return {
        r: parseInt(hex.slice(1, 3), 16),
        g: parseInt(hex.slice(3, 5), 16),
        b: parseInt(hex.slice(5, 7), 16)
    };
}

function themeRgbToHex(r, g, b) {
    return "#" + [r, g, b]
        .map(v => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, "0"))
        .join("");
}

function themeRgbToHsl(r, g, b) {
    r /= 255; g /= 255; b /= 255;
    const max = Math.max(r, g, b), min = Math.min(r, g, b);
    let h = 0, s = 0;
    const l = (max + min) / 2;
    const d = max - min;
    if (d !== 0) {
        s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
        if (max === r) h = (g - b) / d + (g < b ? 6 : 0);
        else if (max === g) h = (b - r) / d + 2;
        else h = (r - g) / d + 4;
        h *= 60;
    }
    return { h: h, s: s, l: l };
}

function themeHslToRgb(h, s, l) {
    h = (((h % 360) + 360) % 360) / 360;
    if (s === 0) {
        const v = Math.round(l * 255);
        return { r: v, g: v, b: v };
    }
    const q = l < 0.5 ? l * (1 + s) : l + s - l * s;
    const p = 2 * l - q;
    const hue = (t) => {
        if (t < 0) t += 1;
        if (t > 1) t -= 1;
        if (t < 1 / 6) return p + (q - p) * 6 * t;
        if (t < 1 / 2) return q;
        if (t < 2 / 3) return p + (q - p) * (2 / 3 - t) * 6;
        return p;
    };
    return {
        r: Math.round(hue(h + 1 / 3) * 255),
        g: Math.round(hue(h) * 255),
        b: Math.round(hue(h - 1 / 3) * 255)
    };
}

function rotateThemeColor(color, degrees) {
    const rgb = themeColorToRgb(color);
    const hsl = themeRgbToHsl(rgb.r, rgb.g, rgb.b);
    const out = themeHslToRgb(hsl.h + degrees, hsl.s, hsl.l);
    return themeRgbToHex(out.r, out.g, out.b);
}

function mixThemeColors(colorA, colorB, amount) {
    const a = themeColorToRgb(colorA);
    const b = themeColorToRgb(colorB);
    const t = Math.max(0, Math.min(1, Number(amount) || 0));
    return themeRgbToHex(a.r + (b.r - a.r) * t, a.g + (b.g - a.g) * t, a.b + (b.b - a.b) * t);
}

function themeColorRgbString(color) {
    const rgb = themeColorToRgb(color);
    return rgb.r + ", " + rgb.g + ", " + rgb.b;
}

function themeContrastColor(color) {
    const rgb = themeColorToRgb(color);
    const lum = (0.299 * rgb.r + 0.587 * rgb.g + 0.114 * rgb.b) / 255;
    return lum > 0.62 ? "#140f1c" : "#ffffff";
}

function applySavedTheme() {
    let theme = data.themeId ? THEME_CATALOG.find(t => t.id === data.themeId) : null;
    if (!theme && data.theme && data.theme.color) {
        theme = {
            id: "custom", name: "Custom",
            color: data.theme.color, hover: data.theme.hover || data.theme.color,
            alpha: data.theme.alpha || "rgba(108,92,231,0.25)",
            bg: THEME_CATALOG[0].bg, card: THEME_CATALOG[0].card, border: THEME_CATALOG[0].border,
            text: THEME_CATALOG[0].text, muted: THEME_CATALOG[0].muted
        };
    }
    if (!theme || (theme.id !== "custom" && !isThemeUnlocked(theme))) {
        theme = THEME_CATALOG[0]; 
        data.themeId = "purple";
    }
    const root = document.documentElement;
    root.style.setProperty("--accent-color", theme.color);
    root.style.setProperty("--accent-hover", theme.hover);
    root.style.setProperty("--accent-light", theme.alpha);
    root.style.setProperty("--accent-on", theme.onAccent || themeContrastColor(theme.color));
    root.style.setProperty("--bg-color", theme.bg);
    root.style.setProperty("--card-bg", theme.card);
    root.style.setProperty("--border-color", theme.border);
    root.style.setProperty("--text-color", theme.text);
    root.style.setProperty("--muted-color", theme.muted);
    root.style.setProperty("--surface", theme.card);
    root.style.setProperty("--surface-hover", theme.border);
    root.style.setProperty("--input-bg", theme.bg.includes("gradient") ? theme.card : theme.bg);
    root.style.setProperty("--title-color", theme.text);
    root.style.setProperty("--heading-color", theme.color);

    const fxPrimary = normalizeThemeColor(theme.color);
    const fxSecondary = normalizeThemeColor(theme.fx2 || theme.hover || theme.color, fxPrimary);
    const fxTertiary = normalizeThemeColor(theme.fx3 || rotateThemeColor(fxPrimary, 62), fxPrimary);
    const fxQuaternary = normalizeThemeColor(theme.fx4 || rotateThemeColor(fxPrimary, -62), fxPrimary);
    root.style.setProperty("--fx-primary", fxPrimary);
    root.style.setProperty("--fx-secondary", fxSecondary);
    root.style.setProperty("--fx-tertiary", fxTertiary);
    root.style.setProperty("--fx-quaternary", fxQuaternary);
    root.style.setProperty("--fx-primary-rgb", themeColorRgbString(fxPrimary));
    root.style.setProperty("--fx-secondary-rgb", themeColorRgbString(fxSecondary));
    root.style.setProperty("--fx-tertiary-rgb", themeColorRgbString(fxTertiary));
    root.style.setProperty("--fx-quaternary-rgb", themeColorRgbString(fxQuaternary));
    root.style.setProperty("--fx-highlight", mixThemeColors(fxPrimary, theme.text || "#ffffff", 0.45));
    root.style.setProperty("--fx-accent-soft", "rgba(" + themeColorRgbString(fxPrimary) + ", 0.12)");
    root.style.setProperty("--fx-accent-line", "rgba(" + themeColorRgbString(fxPrimary) + ", 0.42)");
    root.style.setProperty("--fx-glow-soft", "rgba(" + themeColorRgbString(fxPrimary) + ", 0.18)");
    root.style.setProperty("--fx-glow", "rgba(" + themeColorRgbString(fxPrimary) + ", 0.35)");
    root.style.setProperty("--fx-glow-strong", "rgba(" + themeColorRgbString(fxPrimary) + ", 0.6)");
    root.style.setProperty("--quest-color-blocks", fxPrimary);
    root.style.setProperty("--quest-color-focus", fxTertiary);
    root.style.setProperty("--quest-color-todos", fxQuaternary);
    root.style.setProperty("--quest-color-any_block", mixThemeColors(fxPrimary, fxSecondary, 0.45));

    const fxRgb = themeColorToRgb(fxPrimary);
    const fxHsl = themeRgbToHsl(fxRgb.r, fxRgb.g, fxRgb.b);
    root.style.setProperty("--fx-cyan", fxTertiary);
    root.style.setProperty("--fx-purple", fxPrimary);
    root.style.setProperty("--fx-hue", fxHsl.h + "deg");
    root.style.setProperty("--fx-success", mixThemeColors(fxTertiary, "#34d399", 0.62));
    root.style.setProperty("--fx-warn", mixThemeColors(fxQuaternary, "#fbbf24", 0.62));
    root.style.setProperty("--fx-danger", mixThemeColors(fxSecondary, "#f87171", 0.62));

    document.body.style.background = theme.bg;
    document.body.style.color = theme.text;
    document.querySelectorAll(".card").forEach(el => {
        el.style.background = theme.card;
        el.style.borderColor = theme.border;
    });

    const pill = document.getElementById("xp-pill");
    if (pill) {
        pill.style.background = theme.card;
        pill.style.borderColor = theme.color;
        pill.style.color = theme.text;
    }

    const sidebar = document.getElementById("preset-sidebar");
    if (sidebar) {
        sidebar.style.background = theme.card;
        sidebar.style.color = theme.text;
        sidebar.style.borderColor = theme.border;
    }

    const tlPage = document.getElementById("timeline-page");
    if (tlPage) {
        tlPage.style.background = theme.bg;
        tlPage.style.color = theme.text;
    }


    document.querySelectorAll(".modal-box, .modal-overlay .modal-box").forEach(el => {
        el.style.background = theme.card;
        el.style.borderColor = theme.border;
        el.style.color = theme.text;
    });

}

function renderThemeSwatches() {
    const container = document.getElementById("theme-swatches");
    if (!container) return;
    container.innerHTML = "";
    THEME_CATALOG.forEach(theme => {
        const unlocked = isThemeUnlocked(theme);
        const active = data.themeId === theme.id;
        const cell = document.createElement("button");
        cell.type = "button";
        cell.className = "theme-chip" + (active ? " theme-chip-active" : "") + (!unlocked ? " theme-chip-locked" : "");
        cell.title = unlocked ? theme.name : (theme.crateOnly || String(theme.id||"").startsWith("theme_crate_")
            ? `🔒 ${theme.name}, only unlockable from crates`
            : `🔒 ${theme.name}, level up to unlock`);
        cell.onclick = () => setThemeById(theme.id);

        const swatch = document.createElement("span");
        swatch.className = "theme-chip-swatch";
        if (theme.gradient && theme.bg && String(theme.bg).includes("gradient")) {
            swatch.style.background = theme.bg;
        } else {
            swatch.style.background = `linear-gradient(135deg, ${theme.color}, ${theme.hover})`;
        }

        const label = document.createElement("span");
        label.className = "theme-chip-label";
        const displayName = ((data.themeAliases || {})[theme.id]) || theme.name;
        label.textContent = unlocked ? displayName : "🔒 " + displayName;

        cell.appendChild(swatch);
        cell.appendChild(label);
        container.appendChild(cell);
    });
}

function isChimeUnlocked(chime) {
    if (!chime || chime.id === "default") return true;
    if (chime.crateOnly || String(chime.id || "").startsWith("chime_crate_")) {
        return typeof isCrateUnlocked === "function" && isCrateUnlocked(chime.id);
    }
    const feature = chime.unlockFeature;
    if (feature && FEATURE_UNLOCKS[feature] !== undefined) {
        const info = getLevelInfo(data.xp || 0);
        return info.levelIndex >= FEATURE_UNLOCKS[feature];
    }
    if (chime.rewardId && typeof REWARD_CATALOG !== "undefined") {
        const r = REWARD_CATALOG.find(x => x.id === chime.rewardId);
        if (r) {
            const info = getLevelInfo(data.xp || 0);
            return info.levelIndex >= r.atLevel;
        }
    }
    return false;
}

function renderChimeSwatches() {
    const container = document.getElementById("chime-swatches");
    if (!container) return;
    const active = data.preferredChime || "default";
    container.innerHTML = "";
    CHIME_CATALOG.forEach(ch => {
        const unlocked = isChimeUnlocked(ch);
        const btn = document.createElement("button");
        btn.type = "button";
        btn.className = "chime-chip" + (active === ch.id ? " chime-chip-active" : "") + (!unlocked ? " chime-chip-locked" : "");
        btn.title = unlocked ? ch.name : (ch.crateOnly ? `🔒 ${ch.name}, unlock from crates` : `🔒 ${ch.name}, level up to unlock`);
        btn.innerHTML = `<span class="chime-chip-icon">${unlocked ? "🔔" : "🔒"}</span><span class="chime-chip-label">${ch.name}</span>`;
        btn.onclick = () => {
            if (!unlocked) {
                showToast(ch.crateOnly ? `🔒 ${ch.name} is locked, open crates to unlock` : `🔒 ${ch.name} is locked, rank up to unlock`, "warn");
                return;
            }
            data.preferredChime = ch.id;
            saveData();
            renderChimeSwatches();
            playRewardSound(ch.id === "default" ? "complete" : ch.id, true); 
        };
        container.appendChild(btn);
    });
}

function buildDayTabs() {
    const container = document.getElementById("day-tabs-container");
    if (!container) return;

    container.innerHTML = "";
    DAYS.forEach((day, index) => {
        const button = document.createElement("button");
        button.className = "day-tab";
        button.textContent = day.substring(0, 3);
        button.title = day;
        button.addEventListener("click", () => {
            data.currentDay = index;
            renderCurrentDay();
        });
        container.appendChild(button);
    });
}

function renderCurrentDay() {
    try { checkAutoWeeklyReset(); } catch (e) {}
    const day = DAYS[data.currentDay];

    const label = document.getElementById("current-day-label");
    const routine = document.getElementById("applied-routine-label");
    const date = document.getElementById("applied-date-label");
    const notes = document.getElementById("daily-notes");

    if (label) label.textContent = day;
    if (routine) routine.textContent = "Routine: " + (data.appliedRoutine || "Custom") + (data.recurringRoutine ? "  ·  repeats weekly" : "");
    if (date) date.textContent = "Date: " + getDateForDay(day);
    if (notes) notes.value = data.notes[day] || "";

    ensureSleepBlock();
    updateSidebarDayLabel();
    updateDayTabs();
    renderTasks();
    updateCheckin();
    updateNextTask();
    renderProgressTracker();
    renderWeeklyAnalytics();
    renderTodos();
    if (document.getElementById("timeline-page") && !document.getElementById("timeline-page").classList.contains("hidden")) {
        renderTimeline();
    }
}

function updateSidebarDayLabel() {
    const override = document.getElementById("override-day-name");
    if (override) override.textContent = DAYS[data.currentDay];
}

function updateDayTabs() {
    const tabs = document.querySelectorAll(".day-tab");
    tabs.forEach((tab, index) => {
        tab.classList.toggle("active", index === data.currentDay);
    });
}

function getDateForDay(dayName) {
    const today = new Date();
    const todayIndex = getTodayIndex();
    const targetIndex = DAYS.indexOf(dayName);
    const date = new Date(today);
    date.setDate(today.getDate() + (targetIndex - todayIndex));

    return date.toLocaleDateString(undefined, { day: "2-digit", month: "short", year: "numeric" });
}

function renderProgressTracker() {
    const day = DAYS[data.currentDay];
    const tasks = (data.schedules[day] || []).filter(t => !t.isSleep);
    let badge = document.getElementById("progress-tracker-badge");

    if (!badge) {
        const header = document.querySelector(".card") || document.body;
        badge = document.createElement("div");
        badge.id = "progress-tracker-badge";
        badge.style.fontWeight = "bold";
        badge.style.marginTop = "10px";
        badge.style.color = "#a29bfe";
        header.appendChild(badge);
    }

    if (tasks.length === 0) {
        badge.textContent = "Progress: No tasks planned";
        return;
    }

    const completed = tasks.filter(t => t.completed).length;
    const percent = Math.round((completed / tasks.length) * 100);
    badge.textContent = `📊 Progress: ${completed}/${tasks.length} completed (${percent}%)`;
}

function exportPresets() {
    const payload = {
        type: "Momento_presets",
        version: 1,
        exportedAt: new Date().toISOString(),
        presets: {}
    };
    Object.keys(data.presets || {}).forEach(name => {
        payload.presets[name] = data.presets[name];
    });
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "momento-presets-" + new Date().toISOString().slice(0, 10) + ".json";
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
    showToast("⬆ Presets exported", "info");
}

function importPresets(event) {
    const file = event.target.files && event.target.files[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
        try {
            const parsed = JSON.parse(reader.result);
            let incoming = null;
            if (parsed && parsed.presets && typeof parsed.presets === "object") {
                incoming = parsed.presets;
            } else if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
                const first = Object.values(parsed)[0];
                if (first && typeof first === "object") incoming = parsed;
            }
            if (!incoming) throw new Error("Unrecognized preset file");
            let added = 0;
            Object.keys(incoming).forEach(name => {
                if (!name || typeof incoming[name] !== "object") return;
                const clean = snapshotScheduleAsPreset(incoming[name]);
                if (Object.prototype.hasOwnProperty.call(BUILT_IN_PRESETS, name)) {
                    const alt = uniquePresetName(name);
                    data.presets[alt] = clean;
                } else {
                    data.presets[name] = clean;
                }
                added++;
            });
            saveData();
            if (typeof renderPresetsManager === "function") renderPresetsManager();
            if (typeof populatePresetMenus === "function") populatePresetMenus();
            showToast(`⬇ Imported ${added} preset(s)`, "info");
        } catch (e) {
            console.error(e);
            showToast("Could not import presets, invalid file", "warn");
        }
        event.target.value = "";
    };
    reader.readAsText(file);
}

function exportData() {
    exportPresets();
}

function renderTasks() {
    try { renderGapSuggestions(); } catch (e) {}
    const container = document.getElementById("task-container");
    if (!container) return;

    container.innerHTML = "";
    const day = DAYS[data.currentDay];
    const tasks = data.schedules[day] || [];

    if (tasks.length === 0) {
        const empty = document.createElement("p");
        empty.textContent = "No time blocks yet. Add one below!";
        empty.style.color = "#8f87ae";
        empty.style.textAlign = "center";
        container.appendChild(empty);
        return;
    }

    tasks.forEach((task, index) => {
        
        if (task.isSleep) return;
        createTaskRow(task, index);
    });
}

function createTaskRow(task, index) {
    const container = document.getElementById("task-container");
    const row = document.createElement("div");
    row.className = "task-row";

    const checkbox = document.createElement("input");
    checkbox.type = "checkbox";
    checkbox.checked = !!task.completed;

    const isToday = (typeof getTodayIndex === "function" ? getTodayIndex() : data.currentDay) === data.currentDay;
    if (!isToday) {
        checkbox.disabled = true;
        checkbox.title = "Only today's tasks can be checked off";
    }
    if (task.completed) {
        checkbox.disabled = true;
        checkbox.title = "Completed blocks stay checked";
    }

    checkbox.addEventListener("change", () => {
        const day = DAYS[data.currentDay];
        const wasCompleted = !!task.completed;
        const todayIdx = typeof getTodayIndex === "function" ? getTodayIndex() : data.currentDay;

        if (data.currentDay !== todayIdx) {
            checkbox.checked = wasCompleted;
            showToast("⛔ You can only check off tasks on today's day!", "warn");
            return;
        }
        if (wasCompleted) {
            checkbox.checked = true;
            checkbox.disabled = true;
            if (typeof showToast === "function") showToast("Completed blocks cannot be unchecked", "info");
            return;
        }

        if (checkbox.checked && !wasCompleted) {
            const nowM = new Date().getHours() * 60 + new Date().getMinutes();
            const startM = timeToMinutes(task.start);
            if (startM - nowM > 120) {
                checkbox.checked = false;
                showToast("⛔ Too early, you can only check off tasks within 2 hours of their start.", "warn");
                return;
            }
            task.completed = true;
            if (!task.isSleep) {
                    
                if (task.xpAwarded && !task.xpAmount) task.xpAwarded = false;
                if (!task.xpAwarded) {
                    awardXPForTask(task);
                } else {
                    try {
                        const info = getLevelInfo(data.xp || 0);
                        showXPPopup(task.xpAmount || calcTaskXP(task), task.task || "Task", info);
                    } catch (e) {}
                }
                
                if (!task.keyGenerated) {
                    task.keyGenerated = true;
                    const allowKey = (typeof canRollCrateKeyForBlock !== "function")
                        || canRollCrateKeyForBlock(day, index);
                    if (allowKey) {
                        try { tryGrantCrateKey(0.20, "daily block"); } catch (e) {}
                        try { markSlotClaimed(day, index); } catch (e) {}
                    }
                    
                }
            }
        } else if (!checkbox.checked && wasCompleted) {
            checkbox.checked = true;
            task.completed = true;
            if (typeof showToast === "function") showToast("Completed blocks cannot be unchecked", "info");
            return;
        } else {
            task.completed = checkbox.checked;
        }
        logCompletion(task, checkbox.checked);
        try { syncScheduleQuestProgress(); } catch (e) {}
        saveData();
        renderTasks();
        renderProgressTracker();
        updateXPDisplay();
        enforceLocksAfterXPChange();
        
    });

    const start = document.createElement("span");
    start.className = "time-display";
    start.textContent = task.start || "09:00";
    start.title = "Start time, edit in Block Details";

    const end = document.createElement("span");
    end.className = "time-display";
    end.textContent = task.end || "10:00";
    end.title = "End time, edit in Block Details";

    const activity = document.createElement("span");
    activity.className = "task-name-display";
    activity.textContent = task.task || "Untitled block";
    activity.title = "Click to open Block Details";

    const deleteBtn = document.createElement("button");
    deleteBtn.className = "delete-btn";
    deleteBtn.textContent = "🗑️";
    deleteBtn.addEventListener("click", (e) => {
        e.stopPropagation();
        const day = DAYS[data.currentDay];
        const dayTasksBefore = JSON.parse(JSON.stringify(data.schedules[day] || []));
        const dataXpBefore = data.xp;
        const removedIndex = index;
        let revoked = 0;
        if (task.completed && !task.isSleep && isXPAwardedToday(task)) {
            revoked = revokeXPForTask(task);
        }
        data.schedules[day].splice(index, 1);
        saveData();
        renderTasks();
        renderProgressTracker();
        renderWeeklyAnalytics();
        updateXPDisplay();
        undoCapture(`🗑️ Block "${task.task || "Untitled"}" deleted${revoked ? " (−"+revoked+" XP)" : ""}`, () => {
            data.schedules[day] = dayTasksBefore;
            data.xp = dataXpBefore;
            saveData();
            renderTasks();
            renderProgressTracker();
            renderWeeklyAnalytics();
            updateXPDisplay();
        });
    });

    if (!Array.isArray(task.microTasks)) task.microTasks = [];

    row.appendChild(checkbox);
    row.appendChild(start);
    row.appendChild(end);
    row.appendChild(activity);
    row.appendChild(deleteBtn);

    if (task.completed) row.classList.add("completed");
    if (task.isSleep) row.classList.add("sleep-block");
    if (data.currentDay === getTodayIndex() && isTaskActive(task)) {
        row.classList.add("active-now");
        row.title = "Active now, click 🎯 to focus";
    }

    const wrap = document.createElement("div");
    wrap.className = "task-block-wrap";
    wrap.appendChild(row);

    const controlPanel = document.createElement("div");
    controlPanel.className = "block-control-panel hidden";
    controlPanel.innerHTML = `
        <button type="button" class="ctrl-btn" data-action="focus">🎯 Open in Focus Mode</button>
        <button type="button" class="ctrl-btn" data-action="micro">📝 Add Micro-Task Area</button>
        <button type="button" class="ctrl-btn" data-action="duplicate">📋 Duplicate Block</button>
        <button type="button" class="ctrl-btn" data-action="color">🎨 Change Color</button>
    `;
    controlPanel.addEventListener("click", (e) => {
        const action = e.target.closest("[data-action]")?.dataset.action;
        if (!action) return;
        if (action === "focus") {
            startBlockFocus(task, index);
        } else if (action === "micro") {
            task._microOpen = !task._microOpen;
            microPanel.classList.toggle("open", !!task._microOpen);
        } else if (action === "duplicate") {
            const day = DAYS[data.currentDay];
            const clone = { ...task, id: Date.now() };
            data.schedules[day].splice(index + 1, 0, clone);
            saveData();
            renderTasks();
        } else if (action === "color") {
            const colors = ["#6c5ce7", "#00b894", "#e17055", "#0984e3", "#fdcb6e", "#e84393", "#00cec9"];
            const current = task.color || colors[0];
            const nextIdx = (colors.indexOf(current) + 1) % colors.length;
            task.color = colors[nextIdx];
            row.style.borderColor = task.color;
            row.style.background = `${task.color}18`;
            saveData();
        }
    });

    row.addEventListener("click", (e) => {
        if (e.target.type === "checkbox" || e.target.closest(".delete-btn") || e.target.closest(".ctrl-btn")) return;
        e.stopPropagation();
        openBlockDetail(task, index);
    });

    const microPanel = document.createElement("div");
    microPanel.className = "micro-panel" + (task._microOpen ? " open" : "");
    const microList = document.createElement("ul");
    microList.className = "block-micro-list";
    const renderMicros = () => {
        microList.innerHTML = "";
        (task.microTasks || []).forEach((m, mi) => {
            const li = document.createElement("li");
            li.className = "block-micro-item" + (m.done ? " done" : "");
            const cb = document.createElement("input");
            cb.type = "checkbox";
            cb.checked = !!m.done;
            cb.addEventListener("change", () => {
                m.done = cb.checked;
                li.classList.toggle("done", !!m.done);
                saveData();
            });
            const span = document.createElement("span");
            span.textContent = m.text;
            const rm = document.createElement("button");
            rm.type = "button";
            rm.className = "micro-remove";
            rm.textContent = "✕";
            rm.addEventListener("click", () => {
                task.microTasks.splice(mi, 1);
                saveData();
                renderMicros();
            });
            li.appendChild(cb);
            li.appendChild(span);
            li.appendChild(rm);
            microList.appendChild(li);
        });
    };
    renderMicros();
    const microAdd = document.createElement("div");
    microAdd.className = "block-micro-add";
    const microInput = document.createElement("input");
    microInput.type = "text";
    microInput.placeholder = "Add micro-task…";
    const microAddBtn = document.createElement("button");
    microAddBtn.type = "button";
    microAddBtn.textContent = "+";
    const addMicro = () => {
        const text = microInput.value.trim();
        if (!text) return;
        task.microTasks.push({ text, done: false });
        microInput.value = "";
        saveData();
        renderMicros();
    };
    microAddBtn.addEventListener("click", addMicro);
    microInput.addEventListener("keydown", (e) => {
        if (e.key === "Enter") { e.preventDefault(); addMicro(); }
    });
    microAdd.appendChild(microInput);
    microAdd.appendChild(microAddBtn);
    microPanel.appendChild(microList);
    microPanel.appendChild(microAdd);
    wrap.appendChild(microPanel);

    container.appendChild(wrap);
}
let _blockDetailModal = null;
let _blockDetailTaskRef = null;

function openBlockDetail(task, index) {
    if (!Array.isArray(task.microTasks)) task.microTasks = [];
    _blockDetailTaskRef = { task, index, day: DAYS[data.currentDay] };

    if (!_blockDetailModal) {
        _blockDetailModal = document.createElement("div");
        _blockDetailModal.id = "block-detail-modal";
        _blockDetailModal.className = "modal-overlay hidden";
        _blockDetailModal.innerHTML = `
            <div class="modal-box block-detail-box">
                <div class="modal-header">
                    <h3>📝 Block Details</h3>
                    <button type="button" onclick="closeBlockDetail()" class="close-btn">✕</button>
                </div>
                <div class="modal-body block-detail-body">
                    <div class="block-detail-row">
                        <label>Task</label>
                        <input type="text" id="bd-task-name" placeholder="Block name…">
                    </div>
                    <div class="block-detail-times">
                        <div class="block-detail-row">
                            <label>Start (HH:MM)</label>
                            <input type="text" id="bd-start" placeholder="09:00" maxlength="5" inputmode="numeric">
                        </div>
                        <div class="block-detail-row">
                            <label>End (HH:MM)</label>
                            <input type="text" id="bd-end" placeholder="10:00" maxlength="5" inputmode="numeric">
                        </div>
                    </div>
                    <div class="block-detail-row">
                        <label>Notes</label>
                        <textarea id="bd-notes" placeholder="Extra notes for this block…" rows="3"></textarea>
                    </div>
                    <div class="block-detail-row bd-done-row">
                        <label class="bd-done-label">
                            <input type="checkbox" id="bd-completed">
                            <span>Done (awards XP when saved)</span>
                        </label>
                    </div>
                    <div class="block-detail-row">
                        <label>Micro-tasks</label>
                        <ul id="bd-micro-list" class="bd-micro-list"></ul>
                        <div class="bd-micro-add">
                            <input type="text" id="bd-micro-input" placeholder="Add a step for this block…">
                            <button type="button" id="bd-micro-add-btn" class="btn-primary">+</button>
                        </div>
                    </div>
                    <div class="block-detail-actions">
                        <button type="button" class="ctrl-btn" id="bd-focus-btn">🎯 Open in Focus Mode</button>
                    </div>
                </div>
                <div class="modal-footer">
                    <button type="button" onclick="closeBlockDetail()" class="btn-cancel">Close</button>
                    <button type="button" onclick="saveBlockDetail()" class="btn-save-final">✓ Save</button>
                </div>
            </div>
        `;
        document.body.appendChild(_blockDetailModal);

        _blockDetailModal.addEventListener("click", (e) => {
            if (e.target === _blockDetailModal) closeBlockDetail();
        });

        document.getElementById("bd-micro-add-btn").addEventListener("click", () => {
            const input = document.getElementById("bd-micro-input");
            const text = (input && input.value || "").trim();
            if (!text || !_blockDetailTaskRef) return;
            const t = _blockDetailTaskRef.task;
            if (!Array.isArray(t.microTasks)) t.microTasks = [];
            t.microTasks.push({ text, done: false });
            input.value = "";
            renderBlockDetailMicros();
        });
        document.getElementById("bd-micro-input").addEventListener("keydown", (e) => {
            if (e.key === "Enter") {
                e.preventDefault();
                document.getElementById("bd-micro-add-btn").click();
            }
        });
        document.getElementById("bd-focus-btn").addEventListener("click", () => {
            const ref = _blockDetailTaskRef;
            if (!ref) return;
            closeBlockDetail();
            startBlockFocus(ref.task, ref.index);
        });
    }

    document.getElementById("bd-task-name").value = task.task || "";
    document.getElementById("bd-start").value = formatTime(task.start) || "";
    document.getElementById("bd-end").value = formatTime(task.end) || "";
    attachSmartTimeInput(document.getElementById("bd-start"));
    attachSmartTimeInput(document.getElementById("bd-end"));
    document.getElementById("bd-notes").value = task.notes || "";
    document.getElementById("bd-completed").checked = !!task.completed;
    renderBlockDetailMicros();

    _blockDetailModal.classList.remove("hidden");
}

function renderBlockDetailMicros() {
    const list = document.getElementById("bd-micro-list");
    if (!list || !_blockDetailTaskRef) return;
    const task = _blockDetailTaskRef.task;
    if (!Array.isArray(task.microTasks)) task.microTasks = [];
    list.innerHTML = "";
    task.microTasks.forEach((m, mi) => {
        const li = document.createElement("li");
        li.className = "bd-micro-item" + (m.done ? " done" : "");
        const cb = document.createElement("input");
        cb.type = "checkbox";
        cb.checked = !!m.done;
        cb.addEventListener("change", () => {
            m.done = cb.checked;
            li.classList.toggle("done", !!m.done);
        });
        const span = document.createElement("span");
        span.textContent = m.text;
        const rm = document.createElement("button");
        rm.type = "button";
        rm.className = "micro-remove";
        rm.textContent = "✕";
        rm.addEventListener("click", () => {
            task.microTasks.splice(mi, 1);
            renderBlockDetailMicros();
        });
        li.appendChild(cb);
        li.appendChild(span);
        li.appendChild(rm);
        list.appendChild(li);
    });
}

function closeBlockDetail() {
    if (_blockDetailModal) _blockDetailModal.classList.add("hidden");
}

function saveBlockDetail() {
    const ref = _blockDetailTaskRef;
    if (!ref) return;
    const task = ref.task;
    const wasCompleted = !!task.completed;
    const day = ref.day;

    task.task = document.getElementById("bd-task-name").value.trim() || task.task;
    task.start = parseTime(document.getElementById("bd-start").value) || task.start;
    task.end = parseTime(document.getElementById("bd-end").value) || task.end;
    task.notes = document.getElementById("bd-notes").value.trim();
    const nowDone = !!document.getElementById("bd-completed").checked;

    const todayIdx = typeof getTodayIndex === "function" ? getTodayIndex() : data.currentDay;
    const isToday = DAYS[data.currentDay] === day && data.currentDay === todayIdx;

    if (nowDone && !wasCompleted) {
        if (!isToday) {
            showToast("⛔ You can only mark tasks done on today's day!", "warn");
            document.getElementById("bd-completed").checked = false;
            return;
        }
        const nowM = new Date().getHours() * 60 + new Date().getMinutes();
        const startM = timeToMinutes(task.start);
        if (startM - nowM > 120) {
            showToast("⛔ Too early, only within 2 hours of start.", "warn");
            document.getElementById("bd-completed").checked = false;
            return;
        }
        task.completed = true;
        if (!task.isSleep) {
            task.xpAwarded = false;
            task.xpAmount = 0;
            awardXPForTask(task);
        }
    } else if (!nowDone && wasCompleted) {
        task.completed = true;
        try { const el = document.getElementById("bd-completed"); if (el) el.checked = true; } catch (e) {}
        if (typeof showToast === "function") showToast("Completed blocks cannot be unchecked", "info");
        return;
    } else {
        task.completed = nowDone;
    }

    saveData();
    renderTasks();
    if (typeof renderWeeklyAnalytics === "function") renderWeeklyAnalytics();
    if (typeof renderProgressTracker === "function") renderProgressTracker();
    if (typeof updateXPDisplay === "function") updateXPDisplay();
    if (typeof enforceLocksAfterXPChange === "function") enforceLocksAfterXPChange();
    closeBlockDetail();
    if (nowDone && !wasCompleted && !task.isSleep) {
        
    } else if (!nowDone) {
        showToast("Block updated", "info");
    }
}

function formatTime(t) {
    if (!t) return "";
    if (t.includes && typeof t === "string" && t.length === 5 && t[2] === ":") return t;
    const d = new Date(t.includes("T") ? t : `1970-01-01T${t}`);
    if (isNaN(d.getTime())) return "";
    const hh = String(d.getHours()).padStart(2, "0");
    const mm = String(d.getMinutes()).padStart(2, "0");
    return `${hh}:${mm}`;
}

function attachSmartTimeInput(el) {
    if (!el || el.dataset.smartTime === "1") return;
    el.dataset.smartTime = "1";
    el.setAttribute("maxlength", "5");
    el.setAttribute("inputmode", "numeric");
    el.setAttribute("placeholder", el.placeholder || "09:00");

    el.addEventListener("keydown", (e) => {
        
        if (["Backspace","Delete","Tab","ArrowLeft","ArrowRight","Home","End"].includes(e.key)) return;
        if (e.ctrlKey || e.metaKey || e.altKey) return;
        if (!/^\d$/.test(e.key)) {
            e.preventDefault();
            return;
        }
        const start = el.selectionStart || 0;
        const end = el.selectionEnd || 0;
        let val = el.value || "";
        
        if (start !== end) {
            val = val.slice(0, start) + val.slice(end);
        }
        const digits = val.replace(/\D/g, "");
        
        
        if (digits.length >= 4 && start === end) {
            e.preventDefault();
            return;
        }
    });

    el.addEventListener("input", () => {
        let digits = (el.value || "").replace(/\D/g, "").slice(0, 4);
        if (!digits) { el.value = ""; return; }

        
        if (digits.length === 1) {
            const d = parseInt(digits[0], 10);
            if (d >= 3) {
                el.value = "0" + digits[0] + ":";
                try { el.setSelectionRange(3, 3); } catch(e){}
                return;
            }
            el.value = digits;
            return;
        }
        if (digits.length === 2) {
            let hh = parseInt(digits, 10);
            if (hh > 23) {
                
                digits = digits[0];
                el.value = digits;
                return;
            }
            el.value = digits + ":";
            try { el.setSelectionRange(3, 3); } catch(e){}
            return;
        }
        
        let hh = digits.slice(0, 2);
        let mm = digits.slice(2);
        if (parseInt(hh, 10) > 23) hh = "23";
        if (mm.length === 1) {
            el.value = hh + ":" + mm;
            return;
        }
        if (parseInt(mm, 10) > 59) mm = "59";
        el.value = hh + ":" + mm;
    });

    el.addEventListener("blur", () => {
        const parsed = typeof parseTime === "function" ? parseTime(el.value) : null;
        if (parsed) el.value = parsed;
        else if (el.value && el.value.replace(/\D/g,"").length > 0) {
            
            let d = el.value.replace(/\D/g, "").slice(0,4);
            if (d.length === 1) d = "0" + d + "00";
            else if (d.length === 2) d = d + "00";
            else if (d.length === 3) d = d + "0";
            const p = parseTime(d.slice(0,2) + ":" + d.slice(2));
            if (p) el.value = p;
        }
    });
}

function bindAllSmartTimeInputs(root) {
    const scope = root || document;
    scope.querySelectorAll("#bd-start, #bd-end, input.smart-time, input[data-smart-time]").forEach(attachSmartTimeInput);
}

function parseTime(v) {
    if (!v) return null;
    const m = /^(\d{1,2}):(\d{2})$/.exec(String(v).trim());
    if (!m) return null;
    const hh = parseInt(m[1], 10);
    const mm = parseInt(m[2], 10);
    if (hh < 0 || hh > 23 || mm < 0 || mm > 59) return null;
    const d = new Date(1970, 0, 1, hh, mm);
    return `${String(hh).padStart(2, "0")}:${String(mm).padStart(2, "0")}`;
}

function canOpenBlockInFocus(task) {
    if (!task || task.isSleep) return { ok: false, reason: "Sleep blocks can't be focused." };
    if (task.completed) {
        return { ok: false, reason: "This block is already done." };
    }
    const todayIdx = typeof getTodayIndex === "function" ? getTodayIndex() : data.currentDay;
    if (data.currentDay !== todayIdx) {
        return { ok: false, reason: "You can only focus blocks on today's day." };
    }
    const nowM = new Date().getHours() * 60 + new Date().getMinutes();
    const startM = timeToMinutes(task.start);
    const endM = timeToMinutes(task.end);
    const inWindow = (endM > startM)
        ? (nowM >= startM - 120 && nowM < endM)
        : (nowM >= startM - 120 || nowM < endM);
    if (!inWindow) {
        return { ok: false, reason: "Too early / outside this block's time, only within 2 hours of start until it ends." };
    }
    return { ok: true };
}

function startBlockFocus(task, index) {
    const check = canOpenBlockInFocus(task);
    if (!check.ok) {
        showToast("⛔ " + check.reason, "warn");
        return;
    }
    if (typeof openMusicPage === "function") openMusicPage();
    _focusLengthOverride = blockSplit(task);
    if (typeof openFocusMode === "function") {
        openFocusMode(task, index);
    }
    _focusTaskRef = { task, index, day: DAYS[data.currentDay] };
    const label = document.getElementById("music-focus-task");
    if (label) {
        const active = typeof isTaskActive === "function" && isTaskActive(task);
        label.textContent = (task.task || "Focus block") + (active ? " · active now (+35 XP on finish)" : " · +15 XP on finish");
    }
    if (typeof resetFocusTimer === "function") resetFocusTimer();
    if (!_focusIsRunning && typeof toggleFocusTimer === "function") {
        _focusSecondsLeft = currentWorkMinutes() * 60;
        _focusIsBreak = false;
        toggleFocusTimer();
    }
    const active = typeof isTaskActive === "function" && isTaskActive(task);
    showToast(active ? "Focus linked, finish session for +35 XP" : "Focus linked, finish session for +15 XP", "info");
}

function addTaskRow() {
    const day = DAYS[data.currentDay];
    data.schedules[day].push({ start: "09:00", end: "10:00", task: "", completed: false });
    saveData();
    renderTasks();
    renderProgressTracker();
    renderWeeklyAnalytics();
}

function ensureSleepBlock() {
    
    
    
    DAYS.forEach((day, i) => {
        const tasks = data.schedules[day];
        if (!tasks) return;

        
        const withoutAutoSleep = tasks.filter(t => !t.isSleep);
        data.schedules[day] = withoutAutoSleep;

        if (withoutAutoSleep.length === 0) return;

        const last = withoutAutoSleep[withoutAutoSleep.length - 1];
        if (!last || !last.end) return;

        const nextDay = DAYS[(i + 1) % 7];
        const nextTasks = (data.schedules[nextDay] || []).filter(t => !t.isSleep);
        const wakeTime = (nextTasks.length > 0 && nextTasks[0].start) ? nextTasks[0].start : "07:00";

        
        data.schedules[day].push({
            start: last.end,
            end: wakeTime,
            task: "Sleep 😴",
            completed: false,
            isSleep: true,
            hidden: true
        });
    });
}

function saveSchedule() {
    const day = DAYS[data.currentDay];
    const notes = document.getElementById("daily-notes");
    if (notes) data.notes[day] = notes.value;

    data.schedules[day].sort((a, b) => timeToMinutes(a.start) - timeToMinutes(b.start));
    ensureSleepBlock();
    saveData();
    renderCurrentDay();
    showSavedMessage("✓ Saved & Sorted Successfully!");
}

function renderWeeklyAnalytics() {
    const container = document.getElementById("weekly-analytics-container");
    if (!container) return;

    let totals = { "📚 Study/Work": 0, "🏃 Exercise": 0, "🎮 Gaming/Relax": 0, "🍔 Food": 0, "📌 General": 0 };
    let totalWeekMinutes = 0;

    DAYS.forEach(day => {
        (data.schedules[day] || []).forEach(task => {
            const start = timeToMinutes(task.start);
            const end = timeToMinutes(task.end);
            if (end > start && start !== 99999 && end !== 99999) {
                const duration = end - start;
                const cat = detectCategory(task.task);
                totals[cat] = (totals[cat] || 0) + duration;
                totalWeekMinutes += duration;
            }
        });
    });

    if (totalWeekMinutes === 0) {
        container.innerHTML = "<p style='font-size:0.8rem; color:#8f87ae;'>No task durations logged yet.</p>";
        return;
    }

    let html = "";
    for (const [cat, mins] of Object.entries(totals).sort((a, b) => b[1] - a[1])) {
        if (mins > 0) {
            const hours = (mins / 60).toFixed(1);
            const percent = Math.round((mins / totalWeekMinutes) * 100);
            html += `
                <div class="analytics-bar-item">
                    <div class="analytics-bar-header">
                        <span>${cat}</span>
                        <span>${hours}h (${percent}%)</span>
                    </div>
                    <div class="analytics-bar-track">
                        <div class="analytics-bar-fill" style="width: ${percent}%;"></div>
                    </div>
                </div>`;
        }
    }
    container.innerHTML = html;
}

function playChime() {
    try {
        playRewardSound("complete", true);
    } catch (e) {
        console.error("Audio error:", e);
    }
}

function toggleNotifications() {
    data.notificationsEnabled = !data.notificationsEnabled;
    saveData();
    updateNotifBtnLabel();
    if (data.notificationsEnabled) playChime();
}

function updateNotifBtnLabel() {
    const btn = document.getElementById("notif-toggle-btn");
    if (btn) {
        btn.textContent = data.notificationsEnabled ? "🔔 Sound: ON" : "🔕 Sound: OFF";
    }
}

function toggleSidebar() {
    setTimeout(updateNowPlayingVisibility, 50);
    const sidebar = document.getElementById("preset-sidebar");
    const arrow = document.getElementById("sidebar-arrow");
    if (!sidebar) return;

    const isOpen = sidebar.classList.toggle("open");
    if (arrow) arrow.textContent = isOpen ? "›" : "‹";
}

function populatePresetMenus() {
    const master = document.getElementById("preset-select");
    const single = document.getElementById("single-day-preset-select");
    const deleteSelect = document.getElementById("delete-preset-select");
    const names = Object.keys(data.presets || {}).filter((name) => !isPresetHidden(name));

    if (master) {
        master.innerHTML = '<option value="">Select Master Preset...</option>';
        names.forEach(name => master.appendChild(new Option(name, name)));
    }
    if (single) {
        single.innerHTML = '<option value="">Select Single Day Template...</option>';
        names.forEach(name => single.appendChild(new Option(name, name)));
    }
    if (deleteSelect) {
        deleteSelect.innerHTML = '<option value="">Select Preset to Delete...</option>';
        names.forEach(name => {
            if (!isBuiltInPreset(name)) {
                deleteSelect.appendChild(new Option(name, name));
            }
        });
    }
    updateNotifBtnLabel();
}


function getPresetDayBlocks(presetName, day) {
    const preset = data.presets && data.presets[presetName];
    if (!preset || typeof preset !== "object") return null;
    const raw = preset[day];
    if (!Array.isArray(raw)) return null;
    return raw
        .filter(b => b && (b.task || b.activity))
        .map(b => ({
            task: String(b.task || b.activity || "Block"),
            start: String(b.start || "09:00").slice(0, 5),
            end: String(b.end || "10:00").slice(0, 5),
            completed: false,
            xpAwarded: false,
            xpAmount: 0,
            keyGenerated: false,
            isSleep: !!b.isSleep,
            notes: b.notes || ""
        }))
        .sort((a, b) => timeToMinutes(a.start) - timeToMinutes(b.start));
}

function blocksOverlap(list, startM, endM) {
    return (list || []).some((b) => {
        if (!b) return false;
        const bs = timeToMinutes(b.start);
        const be = timeToMinutes(b.end);
        if (be <= bs) return false;
        return startM < be && endM > bs;
    });
}

function revokeXPForBlocks(blocks) {
    let lost = 0;
    (blocks || []).forEach((t) => {
        try {
            if (!t || t.isSleep) return;
            if (t.completed && isXPAwardedToday(t)) {
                lost += revokeXPForTask(t) || 0;
            }
        } catch (e) {}
    });
    return lost;
}

function writePresetToDay(day, presetName, mode, isToday) {
    const blocks = getPresetDayBlocks(presetName, day);
    const existing = Array.isArray(data.schedules[day]) ? data.schedules[day] : [];

    if (!blocks || !blocks.length) {
        return { changed: false, lost: 0, reason: "no-blocks" };
    }

    const nowM = isToday ? minutesNow() : -1;

    if (mode === "whole" || nowM < 0) {
        const lost = revokeXPForBlocks(existing);
        data.schedules[day] = blocks.map(b => Object.assign({}, b));
        return { changed: true, lost: lost, reason: "whole" };
    }

    const kept = existing.filter((b) => {
        if (!b) return false;
        if (b.completed) return true;
        return timeToMinutes(b.end) <= nowM;
    });

    const fromNow = [];
    blocks.forEach((b) => {
        const s = timeToMinutes(b.start);
        const e = timeToMinutes(b.end);
        if (e <= nowM) return;
        const start = s < nowM ? nowM : s;
        const end = e;
        if (end <= start) return;
        if (blocksOverlap(kept, start, end)) return;
        if (blocksOverlap(fromNow, start, end)) return;
        fromNow.push(Object.assign({}, b, { start: minutesToTime(start), end: minutesToTime(end) }));
    });

    const next = kept.concat(fromNow);
    next.sort((a, b) => timeToMinutes(a.start) - timeToMinutes(b.start));
    data.schedules[day] = next;
    return { changed: true, lost: 0, reason: "rest" };
}

function showPresetApplyChoiceModal(dayLabel, checkedCount) {
    return new Promise((resolve) => {
        let modal = document.getElementById("preset-choice-modal");
        if (!modal) {
            modal = document.createElement("div");
            modal.id = "preset-choice-modal";
            modal.className = "modal-overlay";
            modal.innerHTML = `<div class="modal-box preset-choice-modal">
              <div class="modal-header"><h3>📋 Apply preset</h3><button class="close-btn" id="pc-close">&#10005;</button></div>
              <div class="modal-body">
                <p class="preset-choice-hint">You have <strong>${checkedCount}</strong> completed block(s) for <strong>${dayLabel}</strong>. How do you want to apply the preset?</p>
                <div class="preset-choice-options">
                  <button type="button" class="preset-choice-option preset-choice-option-clean" id="pc-clean">
                    <span class="preset-choice-option-icon">✨</span>
                    <span class="preset-choice-option-text">
                      <b>Cleanly apply for the whole day/week</b>
                      <small>Every day becomes the full preset day, morning slots included. Completed blocks are cleared and the XP they earned today is taken back.</small>
                    </span>
                  </button>
                  <button type="button" class="preset-choice-option preset-choice-option-rest" id="pc-rest">
                    <span class="preset-choice-option-icon">⏭️</span>
                    <span class="preset-choice-option-text">
                      <b>Apply for the rest of the day/week</b>
                      <small>Today keeps what already happened (and its XP), and the preset takes over from now. The rest of the week becomes the full preset day.</small>
                    </span>
                  </button>
                </div>
              </div>
              <div class="modal-footer">
                <button class="btn-cancel" id="pc-cancel">Cancel</button>
              </div>
            </div>`;
            document.body.appendChild(modal);
        }
        const cleanBtn = modal.querySelector("#pc-clean");
        const restBtn = modal.querySelector("#pc-rest");
        const cancelBtn = modal.querySelector("#pc-cancel");
        const closeBtn = modal.querySelector("#pc-close");
        const done = (val) => {
            try {
                modal.classList.add("hidden");
                cleanBtn.onclick = null; restBtn.onclick = null;
                cancelBtn.onclick = null; closeBtn.onclick = null;
            } catch (e) {}
            resolve(val);
        };
        cleanBtn.onclick = () => done("whole");
        restBtn.onclick = () => done("rest");
        cancelBtn.onclick = () => done("cancel");
        closeBtn.onclick = () => done("cancel");
        modal.classList.remove("hidden");
        try { cleanBtn.focus(); } catch (e) {}
    });
}

async function askPresetApplyMode(dayLabel, checkedCount) {
    if (!checkedCount) return "whole";
    const choice = await showPresetApplyChoiceModal(dayLabel, checkedCount);
    if (choice === "cancel") return "cancel";
    return choice === "whole" ? "whole" : "rest";
}

async function applyPresetToWeek(presetName) {
    const name = presetName;
    if (!name || !data.presets || !data.presets[name]) {
        showToast("That preset no longer exists", "warn");
        return false;
    }
    const todayIdx = typeof getTodayIndex === "function" ? getTodayIndex() : 0;
    const todayName = DAYS[todayIdx];
    const checked = ((data.schedules && data.schedules[todayName]) || []).filter(b => b.completed).length;

    const mode = await askPresetApplyMode("today", checked);
    if (mode === "cancel") return false;
    const schedulesBefore = JSON.parse(JSON.stringify(data.schedules));
    const appliedRoutineBefore = data.appliedRoutine;
    const dataXpBefore = data.xp;

    let lost = 0;
    let changed = 0;
    for (let i = todayIdx; i < DAYS.length; i++) {
        const day = DAYS[i];
        const r = writePresetToDay(day, name, mode, i === todayIdx);
        lost += r.lost || 0;
        if (r.changed) changed++;
    }
    data.appliedRoutine = name;
    saveData();
    renderCurrentDay();
    updateXPDisplay();
    enforceLocksAfterXPChange();
    const scope = mode === "whole" ? "whole day/week" : "rest of day/week";
    showSavedMessage(lost > 0
        ? `✓ "${name}" applied to ${changed} day(s) (${scope}) · −${lost} XP taken back`
        : `✓ "${name}" applied to ${changed} day(s) (${scope}).`);
    undoCapture(`📋 Preset "${name}" applied to ${changed} day(s)`, () => {
        data.schedules = schedulesBefore;
        data.appliedRoutine = appliedRoutineBefore;
        data.xp = dataXpBefore;
        saveData();
        renderCurrentDay();
        updateXPDisplay();
        enforceLocksAfterXPChange();
    });
    return true;
}

async function applyPresetToSingleDay(day, presetName) {
    const name = presetName;
    if (!name || !data.presets || !data.presets[name]) {
        showToast("That preset no longer exists", "warn");
        return false;
    }
    const todayIdx = typeof getTodayIndex === "function" ? getTodayIndex() : 0;
    const isToday = (DAYS.indexOf(day) === todayIdx);
    const checked = ((data.schedules && data.schedules[day]) || []).filter(b => b.completed).length;

    const mode = await askPresetApplyMode(isToday ? "today" : day, checked);
    if (mode === "cancel") return false;
    const schedulesBefore = JSON.parse(JSON.stringify(data.schedules));
    const appliedRoutineBefore = data.appliedRoutine;
    const dataXpBefore = data.xp;

    const r = writePresetToDay(day, name, mode, isToday);
    if (!r.changed && r.reason === "no-blocks") {
        showToast(`"${name}" has no blocks for ${day}`, "info");
        return false;
    }
    data.appliedRoutine = `${name} → ${day}`;
    saveData();
    renderCurrentDay();
    updateXPDisplay();
    enforceLocksAfterXPChange();
    showSavedMessage(r.lost > 0
        ? `✓ "${name}" applied to ${day} · −${r.lost} XP taken back`
        : `✓ "${name}" applied to ${day}.`);
    undoCapture(`📋 Preset "${name}" applied to ${day}`, () => {
        data.schedules = schedulesBefore;
        data.appliedRoutine = appliedRoutineBefore;
        data.xp = dataXpBefore;
        saveData();
        renderCurrentDay();
        updateXPDisplay();
        enforceLocksAfterXPChange();
    });
    return true;
}

async function applyPreset(presetName) {
    let name = presetName;
    if (!name) {
        const select = document.getElementById("preset-select");
        name = (select && select.value) ? select.value : "";
    }
    if (!name) return alert("Select a preset first.");
    if (!confirm(`Apply "${name}" to today and upcoming days only? Past days stay as-is.`)) return false;
    const ok = await applyPresetToWeek(name);
    const select = document.getElementById("preset-select");
    if (select) select.value = "";
    return ok;
}

async function applyNamedPreset(name) {
    if (!name || !data.presets || !data.presets[name]) return;
    if (!confirm(`Apply "${name}" to today and upcoming days only? Past days stay as-is.`)) return false;
    return applyPresetToWeek(name);
}

async function applySingleDayPreset() {
    const select = document.getElementById("single-day-preset-select");
    if (!select || !select.value) return alert("Select a preset first.");
    const name = select.value;
    const day = DAYS[data.currentDay];
    const ok = await applyPresetToSingleDay(day, name);
    select.value = "";
    return ok;
}

async function applyCustomDayPreset(day, name) {
    if (!day || !name) return false;
    return applyPresetToSingleDay(day, name);
}

function createNewPreset() {
    const input = document.getElementById("new-preset-name");
    if (!input) return;

    const name = input.value.trim();
    if (!name || data.presets[name]) return alert("Enter a valid new preset name.");

    const newPreset = snapshotScheduleAsPreset(data.schedules);
    data.presets[name] = newPreset;
    saveData();
    populatePresetMenus();
    renderPresetsManager();
    input.value = "";
    alert(`Saved current schedule as "${name}"!`);
}

function deleteSelectedPreset() {
    const select = document.getElementById("delete-preset-select");
    if (!select || !select.value) return alert("Select a preset to delete.");

    const name = select.value;
    if (Object.prototype.hasOwnProperty.call(BUILT_IN_PRESETS, name)) return alert("Built-in presets cannot be deleted.");
    if (!confirm(`Delete "${name}" permanently?`)) return;

    delete data.presets[name];
    saveData();
    populatePresetMenus();
    renderPresetsManager();
    showSavedMessage(`✓ "${name}" deleted.`);
}

let _lastFlapTime = "";

function setFlapDigit(key, value) {
    const el = document.querySelector(`[data-flap="${key}"]`);
    if (!el) return;
    const card = el.querySelector(".flap-card") || el;
    const next = String(value);
    if (card.textContent === next) return;
    el.classList.remove("flap-flip");
    void el.offsetWidth; 
    card.textContent = next;
    el.classList.add("flap-flip");
}

function updateClock() {
    const now = new Date();
    const fmt = getClockFormat();
    let h24 = now.getHours();
    const m = now.getMinutes();
    const s = now.getSeconds();
    const ampm = h24 >= 12 ? "PM" : "AM";
    let hDisp = h24;
    if (fmt === "12") {
        hDisp = h24 % 12;
        if (hDisp === 0) hDisp = 12;
    }
    const hStr = fmt === "12" ? String(hDisp).padStart(2, " ") : String(hDisp).padStart(2, "0");
    const mStr = String(m).padStart(2, "0");
    const timeStr = (fmt === "12" ? String(hDisp) : String(hDisp).padStart(2, "0")) + ":" + mStr;
    const stamp = timeStr + (fmt === "12" ? ampm : "24") + (data.clockTheme || "plain");

    const clock = document.getElementById("live-clock");
    if (clock) {
        const type = data.clockTheme || clock.getAttribute("data-clock-type") || "plain";
        if (clock.getAttribute("data-clock-type") !== type || clock.getAttribute("data-clock-format") !== fmt) {
            buildClockShell(type);
        }
        const analogTypes = { analog: 1, roman: 1, celestial: 1, voidgate: 1 };
        if (analogTypes[type]) {
            const hourAngle = ((h24 % 12) + m / 60) * 30;
            const minAngle = (m + s / 60) * 6;
            const secAngle = s * 6;
            const setHand = (id, angle, len) => {
                
                let el = clock.querySelector("#" + id) || clock.querySelector("." + id) || document.getElementById(id);
                if (!el) return;
                const rad = (angle - 90) * Math.PI / 180;
                el.setAttribute("x2", String(50 + Math.cos(rad) * len));
                el.setAttribute("y2", String(50 + Math.sin(rad) * len));
            };
            setHand("analog-hour", hourAngle, 22);
            setHand("analog-minute", minAngle, 30);
            setHand("analog-second", secAngle, 34);
        } else if (type === "plain" || type === "digital" || type === "crystal" || type === "ember" || type === "aurora" || type === "orbit" || type === "chrono") {
            const tEl = clock.querySelector('[data-flap="time"]');
            const aEl = clock.querySelector('[data-flap="ampm"]');
            if (tEl) tEl.textContent = timeStr;
            if (aEl) aEl.textContent = fmt === "12" ? ampm : "";
        } else if (type === "stacked") {
            const hEl = clock.querySelector('[data-flap="h"]');
            const mEl = clock.querySelector('[data-flap="m"]');
            const aEl = clock.querySelector('[data-flap="ampm"]');
            if (hEl) hEl.textContent = fmt === "12" ? String(hDisp) : String(hDisp).padStart(2, "0");
            if (mEl) mEl.textContent = mStr;
            if (aEl) aEl.textContent = fmt === "12" ? ampm : "";
        } else if (type === "binary") {
            const bin = clock.querySelector('[data-flap="binary"]');
            if (bin) {
                const toDots = (n, bits) => {
                    let s = "";
                    for (let i = bits - 1; i >= 0; i -= 1) {
                        const on = (n >> i) & 1;
                        s += '<span class="bin-dot ' + (on ? "on" : "") + '"></span>';
                    }
                    return s;
                };
                const hh = fmt === "12" ? hDisp : h24;
                bin.innerHTML =
                    '<div class="bin-col" title="H">' + toDots(hh, 5) + '</div>' +
                    '<div class="bin-col" title="M">' + toDots(m, 6) + '</div>';
            }
        } else if (type === "station" || type === "flap" || stamp !== _lastFlapTime) {
            
            const setCell = (key, val) => {
                const el = clock.querySelector('[data-flap="' + key + '"]');
                if (!el) {
                    try { setFlapDigit(key, val); } catch (e) {}
                    return;
                }
                if (el.querySelector && el.querySelector(".flap-card")) {
                    const card = el.querySelector(".flap-card");
                    if (card) card.textContent = val || "";
                } else {
                    el.textContent = val || "";
                }
            };
            setCell("h1", hStr[0] === " " ? (fmt === "24" ? "0" : "") : hStr[0]);
            setCell("h2", hStr[1]);
            setCell("m1", mStr[0]);
            setCell("m2", mStr[1]);
            setCell("ampm", fmt === "12" ? ampm : "");
            const h1 = clock.querySelector('[data-flap="h1"]');
            if (h1) h1.classList.toggle("flap-empty", hStr[0] === " " && fmt === "12");
            const amEl = clock.querySelector('[data-flap="ampm"]');
            if (amEl) amEl.style.display = fmt === "12" ? "" : "none";
        }
    }
    _lastFlapTime = stamp;

    const datee = document.getElementById("live-date");
    if (datee) {
        datee.textContent = now.toDateString();
    }
    updateNextTask();
}

function isTaskActive(task) {
    if (!task.start || !task.end) return false;
    const current = new Date().getHours() * 60 + new Date().getMinutes();
    return current >= timeToMinutes(task.start) && current < timeToMinutes(task.end) && !task.completed;
}

function updateActiveTask() {
    const rows = document.querySelectorAll(".task-row");
    
    const tasks = (data.schedules[DAYS[data.currentDay]] || []).filter(t => !t.isSleep);
    const isViewingToday = data.currentDay === getTodayIndex();

    rows.forEach((row, index) => {
        const task = tasks[index];
        if (task) {
            row.classList.toggle("active-now", isViewingToday && isTaskActive(task));
            row.classList.toggle("completed", !!task.completed);
        }
    });
}

function formatDuration(mins) {
    mins = Math.max(0, Math.round(mins));
    if (mins < 60) return mins + "m";
    const h = Math.floor(mins / 60);
    const m = mins % 60;
    if (m === 0) return h + (h === 1 ? " hour" : " hours");
    return h + "h " + m + "m";
}

function updateNextTask() {
    const badge = document.getElementById("next-task-badge");
    if (!badge) return;

    const current = new Date().getHours() * 60 + new Date().getMinutes();
    const day = DAYS[getTodayIndex()];
    const tasks = [...(data.schedules[day] || [])].filter(t => !t.completed).sort((a, b) => timeToMinutes(a.start) - timeToMinutes(b.start));

    const active = tasks.find(t => current >= timeToMinutes(t.start) && current < timeToMinutes(t.end));
    const next = tasks.find(t => timeToMinutes(t.start) > current);

    if (active && active.task !== currentActiveTaskName) {
        currentActiveTaskName = active.task;
        if (data.notificationsEnabled) {
            playChime();
        }
    } else if (!active) {
        currentActiveTaskName = null;
    }

    let html = "";
    if (active) {
        const left = timeToMinutes(active.end) - current;
        html += `<div class="status-chip chip-now"><span class="chip-label">NOW</span><span class="chip-text">${active.task || "Untitled"}</span><span class="chip-time">(${formatDuration(left)} left)</span></div>`;
    } else {
        const idleText = next
            ? "Nothing right now, you're free until the next block"
            : "No active or upcoming tasks left for today";
        html += `<div class="status-chip chip-idle"><span class="chip-label">IDLE</span><span class="chip-text">☕ ${idleText}</span></div>`;
    }
    if (next) {
        const until = timeToMinutes(next.start) - current;
        html += `<div class="status-chip chip-next"><span class="chip-label">NEXT</span><span class="chip-text">${next.task || "Untitled"}</span><span class="chip-time">@ ${next.start} (in ${formatDuration(until)})</span></div>`;
    }

    badge.innerHTML = html;
}

function updateCheckin() {
    const prompt = document.getElementById("today-prompt");
    if (!prompt) return;

    const selectedDay = DAYS[data.currentDay];
    const tasks = data.schedules[selectedDay] || [];
    const todayIso = isoDate();
    const dueTodos = (data.todos || []).filter(t => t && !t.completed && t.dueDate === todayIso);

    let base = "";
    if (tasks.length === 0) {
        base = `Schedule for ${selectedDay} is empty.`;
    } else {
        const completed = tasks.every(task => task.completed);
        base = completed
            ? `🔥 All tasks for ${selectedDay} complete!`
            : `Ready to take on ${selectedDay}?`;
    }
    if (dueTodos.length) {
        const names = dueTodos.slice(0, 3).map(t => t.text || "To-do").join(", ");
        const more = dueTodos.length > 3 ? ` (+${dueTodos.length - 3} more)` : "";
        base += ` · 📋 ${names}${more} ${dueTodos.length === 1 ? "is" : "are"} due today`;
    }
    prompt.textContent = base;
}

function showSavedMessage(message) {
    const status = document.getElementById("save-status");
    if (!status) return alert(message);
    status.textContent = message;
    status.classList.add("show");
    setTimeout(() => status.classList.remove("show"), 2200);
}

const RANK_TIERS = [
    { name: "Starter",            sub: ["I","II","III","IV","V"], xpPer: 100  },
    { name: "Beginner",           sub: ["1","2","3","4","5"],     xpPer: 200  },
    { name: "Amateur",            sub: ["1","2","3","4","5"],     xpPer: 350  },
    { name: "Above Average Kid",  sub: ["1","2","3","4","5"],     xpPer: 550  },
    { name: "Skilled",            sub: ["1","2","3","4","5"],     xpPer: 850  },
    { name: "Expert",             sub: ["1","2","3","4","5"],     xpPer: 1300 },
    { name: "Exemplar",           sub: ["1","2","3","4","5"],     xpPer: 2000 },
    { name: "Master",             sub: ["1","2","3","4","5"],     xpPer: 3200 },
    { name: "Legend",             sub: ["1","2","3","4","5"],     xpPer: 5000 },
    { name: "Mythic",             sub: ["I","II","III","IV","V"], xpPer: 8000 },
    { name: "Celestial",          sub: ["I","II","III","IV","V","VI","VII","VIII","IX","X"], xpPer: 12000 }
];

const LEVEL_TABLE = [];
(function buildLevelTable() {
    let cum = 0;
    RANK_TIERS.forEach(tier => {
        tier.sub.forEach(s => {
            cum += tier.xpPer;
            LEVEL_TABLE.push({
                rank: `${tier.name} ${s}`,
                xpNeeded: cum,
                tier: tier.name,
                stepCost: tier.xpPer
            });
        });
    });
})();

function getLevelInfo(xp) {
    xp = xp || 0;
    let prev = 0;
    for (let i = 0; i < LEVEL_TABLE.length; i++) {
        if (xp < LEVEL_TABLE[i].xpNeeded) {
            return {
                rank: LEVEL_TABLE[i].rank,
                levelIndex: i,
                currentXP: xp - prev,
                needed: LEVEL_TABLE[i].xpNeeded - prev,
                totalXP: xp,
                nextRank: LEVEL_TABLE[i].rank,
                progress: (xp - prev) / (LEVEL_TABLE[i].xpNeeded - prev)
            };
        }
        prev = LEVEL_TABLE[i].xpNeeded;
    }
    const last = LEVEL_TABLE[LEVEL_TABLE.length - 1];
    return {
        rank: last.rank + "+",
        levelIndex: LEVEL_TABLE.length - 1,
        currentXP: xp - prev,
        needed: 999999,
        totalXP: xp,
        nextRank: "MAX",
        progress: 1
    };
}

const REWARD_CATALOG = [
    
    { id: "crate_keys_1",     atLevel: 1,  name: "1 Crate Key",           desc: "Earn 1 crate key", crateKeys: 1 },
    { id: "xp_boost_s3",      atLevel: 2,  name: "+20 Bonus XP",          desc: "One-time +20 XP at Starter III", bonusXP: 20 },
    { id: "crate_keys_3",     atLevel: 3,  name: "1 Crate Key",           desc: "Earn 1 crate key", crateKeys: 1 },
    { id: "theme_cyan",       atLevel: 4,  name: "Cyan Theme",            desc: "Unlock the Cyan colour theme" },
    { id: "crate_keys_5",     atLevel: 5,  name: "1 Crate Key",           desc: "Earn 1 crate key", crateKeys: 1 },
    { id: "xp_boost_b2",      atLevel: 6,  name: "+35 Bonus XP",          desc: "One-time +35 XP at Beginner 2", bonusXP: 35 },
    { id: "feature_timeline", atLevel: 7,  name: "Timeline Visualizer",   desc: "Unlock the day timeline visualizer" },
    { id: "crate_keys_8",     atLevel: 8,  name: "2 Crate Keys",          desc: "Earn 2 crate keys", crateKeys: 2 },
    { id: "theme_coral",      atLevel: 9,  name: "Coral Theme",           desc: "Unlock the Coral colour theme" },
    { id: "sound_chill",      atLevel: 10, name: "Chill Chime",            desc: "Softer completion tone" },
    { id: "theme_amber",      atLevel: 11, name: "Amber Theme",           desc: "Unlock the Amber colour theme" },
    { id: "feature_analyser", atLevel: 12, name: "Week Analyser",         desc: "Unlock Analyse My Week" },
    { id: "sound_drum",       atLevel: 13, name: "Drum Hit",              desc: "Punchy drum on task complete" },
    { id: "theme_green",      atLevel: 14, name: "Green Theme",           desc: "Unlock the Green colour theme" },
    { id: "confetti",         atLevel: 15, name: "Confetti Celebration",  desc: "Confetti on big XP gains" },
    { id: "theme_rose",       atLevel: 16, name: "Rose Theme",            desc: "Unlock the Rose colour theme" },
    { id: "sound_levelup",    atLevel: 17, name: "Level-Up Fanfare",      desc: "Special arpeggio when you level up" },
    { id: "theme_ocean",      atLevel: 18, name: "Ocean Theme",           desc: "Unlock the Ocean colour theme" },
    { id: "cosmetic_particles", atLevel: 19, name: "XP Particles",        desc: "Floating particles when you earn XP" },
    { id: "theme_forest",     atLevel: 20, name: "Forest Theme",          desc: "Unlock the Forest colour theme" },
    { id: "focus_plus",       atLevel: 21, name: "Focus+ Quick Sprint",  desc: "Unlock the 17/3 focus length (short bursts, short breaks)" },
    { id: "focus_deep",       atLevel: 34, name: "Focus+ Deep Work",    desc: "Unlock the 50/10 focus length (long sessions, long breaks)" },
    { id: "theme_gold",       atLevel: 22, name: "Gold Theme",            desc: "Unlock the Gold colour theme" },
    { id: "sound_crystal",    atLevel: 23, name: "Crystal Chime",         desc: "Bright crystalline completion tone" },
    { id: "xp_boost_skilled", atLevel: 24, name: "+100 Bonus XP",         desc: "One-time +100 XP at Skilled 5", bonusXP: 100 },
    { id: "theme_neon",       atLevel: 25, name: "Neon Theme",            desc: "Unlock the Neon colour theme" },
    { id: "cosmetic_glow",    atLevel: 26, name: "Block Glow",            desc: "Active blocks get a soft pulse glow" },
    { id: "theme_sunset",     atLevel: 27, name: "Sunset Gradient",       desc: "Unlock the Sunset gradient theme" },
    { id: "sound_victory",    atLevel: 28, name: "Victory Fanfare",       desc: "Special chime on task complete" },
    { id: "theme_aurora",     atLevel: 29, name: "Aurora Theme",          desc: "Northern-lights style gradient" },
    { id: "theme_candy",      atLevel: 30, name: "Candy Theme",           desc: "Sweet pink gradient theme" },
    { id: "sound_sparkle",    atLevel: 31, name: "Sparkle Cascade",       desc: "Sparkly cascade on level-up" },
    { id: "badge_legend",     atLevel: 32, name: "Legend Badge",          desc: "Show a Legend badge on your progress pill" },
    { id: "theme_midnight",   atLevel: 33, name: "Midnight Theme",        desc: "Unlock the Midnight colour theme" },
    { id: "theme_glacier",    atLevel: 35, name: "Glacier Theme",         desc: "Icy blue glacial gradient" },
    { id: "theme_ember",      atLevel: 37, name: "Ember Theme",           desc: "Fiery dark orange gradient" },
    { id: "crate_keys_37",    atLevel: 38, name: "7 Crate Keys",          desc: "Earn 7 crate keys", crateKeys: 7 },
    { id: "theme_toxic",      atLevel: 40, name: "Toxic Theme",           desc: "Neon acid green gradient" },
    { id: "xp_boost_master",  atLevel: 41, name: "+250 Bonus XP",         desc: "One-time +250 XP at Master 4", bonusXP: 250 },
    { id: "theme_royal",      atLevel: 43, name: "Royal Theme",           desc: "Deep purple radial glow" },
    { id: "cosmetic_streakfire", atLevel: 44, name: "Streak Fire",        desc: "Animated fire icon on long streaks" },
    { id: "theme_bloodmoon",  atLevel: 46, name: "Blood Moon Theme",      desc: "Crimson night gradient" },
    { id: "theme_matrix",     atLevel: 48, name: "Matrix Theme",          desc: "Classic green-on-black" },
    { id: "crate_keys_39",    atLevel: 39, name: "8 Crate Keys",          desc: "Earn 8 crate keys", crateKeys: 8 },
    { id: "crate_keys_43",    atLevel: 43, name: "3 Crate Keys",          desc: "Earn 3 crate keys", crateKeys: 3 },
    { id: "crate_keys_45",    atLevel: 45, name: "3 Crate Keys",          desc: "Earn 3 crate keys", crateKeys: 3 },
    { id: "crate_keys_47",    atLevel: 47, name: "5 Crate Keys",          desc: "Earn 5 crate keys", crateKeys: 5 },
    { id: "theme_mythic",     atLevel: 48, name: "Mythic Aura",           desc: "Special Mythic glow on the XP pill" },
    { id: "title_mythic",     atLevel: 49, name: "Mythic Title",          desc: "Unlock the Mythic title under Momento" },
    { id: "theme_vaporwave",  atLevel: 50, name: "Vaporwave Theme",       desc: "Pink, violet and cyan gradient with its own four-colour palette" },
    { id: "theme_cyberpunk",  atLevel: 51, name: "Cyberpunk Theme",       desc: "Yellow, cyan and magenta on deep violet" },
    { id: "theme_solar",      atLevel: 52, name: "Solar Theme",           desc: "Orange, gold and rose sunset palette" },
    { id: "theme_lagoon",     atLevel: 53, name: "Lagoon Theme",          desc: "Teal, blue and violet water palette" },
    { id: "theme_molten",     atLevel: 54, name: "Molten Theme",          desc: "Crimson, orange and gold heat palette" },
    { id: "theme_borealis",   atLevel: 55, name: "Borealis Theme",        desc: "Green, cyan and violet northern lights" },
    { id: "theme_inferno",    atLevel: 56, name: "Inferno Theme",         desc: "Red, violet and orange inferno glow" },
    { id: "theme_arctic",     atLevel: 57, name: "Arctic Theme",          desc: "Ice blue, periwinkle and lavender" },
    { id: "theme_solstice",   atLevel: 58, name: "Solstice Theme",        desc: "Amber, scarlet and magenta" },
    { id: "theme_prism",      atLevel: 59, name: "Prism Theme",           desc: "The full spectrum in one theme" },
];

const CHIME_CATALOG = [
    { id: "default",  name: "Classic",   rewardId: null,           unlockFeature: null },
    { id: "victory",  name: "Victory",   rewardId: "sound_victory", unlockFeature: "sound_victory" },
    { id: "levelup",  name: "Fanfare",   rewardId: "sound_levelup", unlockFeature: "sound_levelup" },
    { id: "chill",    name: "Chill",     rewardId: "sound_chill",   unlockFeature: "sound_chill" },
    { id: "crystal",  name: "Crystal",   rewardId: "sound_crystal", unlockFeature: "sound_crystal" },
    { id: "drum",     name: "Drum",      rewardId: "sound_drum",    unlockFeature: "sound_drum" },
    { id: "sparkle",  name: "Sparkle",   rewardId: "sound_sparkle", unlockFeature: "sound_sparkle" },
    
    { id: "chime_crate_prism",   name: "Prism",   crateOnly: true },
    { id: "chime_crate_thunder", name: "Thunder", crateOnly: true },
];

const FEATURE_UNLOCKS = {
    timeline: 7,        
    analyser: 12,       
    ai_generate: 0,     
    ai_theme: 0,        
    ai_regenerate: 4,   
    ai_clear_day: 3,    
    ai_clear_week: 7,   
    ai_bulk_edit: 6,    
    sound_victory: 19,
    sound_levelup: 10,
    sound_chill: 28,
    sound_crystal: 13,
    sound_drum: 21,
    sound_sparkle: 29,
};

function checkAndUnlockRewards(levelIndex) {
    const newly = [];
    REWARD_CATALOG.forEach(r => {
        if (levelIndex >= r.atLevel && !(data.rewardsUnlocked || []).includes(r.id)) {
            data.rewardsUnlocked = data.rewardsUnlocked || [];
            data.rewardsUnlocked.push(r.id);
            if (r.bonusXP) {
                data.xp = (data.xp || 0) + r.bonusXP;
            }
            if (r.crateKeys) {
                data.crateKeys = (Number(data.crateKeys) || 0) + Number(r.crateKeys);
                try { if (typeof updateCrateKeysBadge === "function") updateCrateKeysBadge(); } catch (e) {}
            }
            newly.push(r);
        }
    });
    if (newly.length) {
        saveData();
        newly.forEach(r => showRewardUnlock(r));
        if (typeof renderThemeSwatches === "function") renderThemeSwatches();
        if (typeof renderChimeSwatches === "function") renderChimeSwatches();
        if (typeof updateFeatureLocks === "function") updateFeatureLocks();
        if (typeof updateXPDisplay === "function") updateXPDisplay();
    }
}

function isFeatureUnlocked(feature) {
    const need = FEATURE_UNLOCKS[feature];
    if (need === undefined || need === 0) return true;
    const info = getLevelInfo(data.xp || 0);
    return info.levelIndex >= need;
}

function updateFeatureLocks() {
    const tlBadge = document.getElementById("timeline-lock-badge");
    if (tlBadge) tlBadge.style.display = isFeatureUnlocked("timeline") ? "none" : "inline";
    const analyseBtn = document.querySelector(".btn-analyse");
    if (analyseBtn) {
        if (!isFeatureUnlocked("analyser")) {
            analyseBtn.classList.add("btn-locked");
            analyseBtn.title = "🔒 Unlock at Amateur 3";
        } else {
            analyseBtn.classList.remove("btn-locked");
            analyseBtn.title = "";
        }
    }
    if (!isFeatureUnlocked("timeline")) {
        const page = document.getElementById("timeline-page");
        if (page && !page.classList.contains("hidden")) {
            page.classList.add("hidden");
            showToast("🔒 Timeline locked again, climb back to Beginner 3", "warn");
        }
    }
}

function showRewardUnlock(reward) {
    const DURATION = 7000; 
    const el = document.createElement("div");
    el.className = "reward-toast";
    el.innerHTML = `
        <strong>🎁 Reward Unlocked!</strong><br>${reward.name}<br><small>${reward.desc}</small>
        <div class="reward-toast-timer" aria-hidden="true"><div class="reward-toast-timer-fill"></div></div>`;
    document.body.appendChild(el);
    setTimeout(() => {
        el.classList.add("show");
        const fill = el.querySelector(".reward-toast-timer-fill");
        if (fill) {
            fill.style.transition = "none";
            fill.style.width = "100%";
            requestAnimationFrame(() => {
                requestAnimationFrame(() => {
                    fill.style.transition = `width ${DURATION}ms linear`;
                    fill.style.width = "0%";
                });
            });
        }
    }, 50);
    setTimeout(() => { el.classList.remove("show"); setTimeout(() => el.remove(), 450); }, DURATION + 50);
}

function isRewardUnlockedByRank(idOrReward) {
    const r = typeof idOrReward === "string"
        ? (typeof REWARD_CATALOG !== "undefined" ? REWARD_CATALOG.find(x => x.id === idOrReward) : null)
        : idOrReward;
    if (!r) return false;
    const info = getLevelInfo(data.xp || 0);
    return info.levelIndex >= r.atLevel;
}

function hasReward(id) {
    return isRewardUnlockedByRank(id);
}

function syncRewardsToLevel() {
    if (typeof REWARD_CATALOG === "undefined") return;
    const info = getLevelInfo(data.xp || 0);
    data.rewardsUnlocked = REWARD_CATALOG
        .filter(r => info.levelIndex >= r.atLevel)
        .map(r => r.id);
}

function awardXPForTask(task) {
    if (!task || task.isSleep) return;
    if (task.xpAwarded) return;

    let xpGain = calcTaskXP(task);
    const streakBonus = Math.min(30, Math.max(0, (data.streak || 0)));
    xpGain += streakBonus;
    
    try {
        const mult = (typeof getActiveXpMultiplier === "function") ? getActiveXpMultiplier() : 1;
        if (mult > 1) xpGain = Math.round(xpGain * mult);
    } catch (e) {}

    data.xp = (data.xp || 0) + xpGain;
    data.totalTasksCompleted = (data.totalTasksCompleted || 0) + 1;
    task.xpAwarded = true;
    task.xpAmount = xpGain;
    task.xpAwardedOn = new Date().toDateString();
    try { if (typeof trackQuestProgress === "function") trackQuestProgress("blocks", 1); } catch (e) {}

    const todayStr = new Date().toDateString();
    if (data.lastCompletedDate !== todayStr) {
        const yesterday = new Date();
        yesterday.setDate(yesterday.getDate() - 1);
        if (data.lastCompletedDate === yesterday.toDateString()) {
            data.streak = (data.streak || 0) + 1;
        } else {
            const broken = data.streak || 0;
            if (broken > 1 && data.lastCompletedDate) {
                const penalty = Math.min(200, broken * 5);
                data.xp = Math.max(0, (data.xp || 0) - penalty);
                showToast(`Streak broken (${broken}d) −${penalty} XP`, "warn");
            }
            data.streak = 1;
        }
        data.lastCompletedDate = todayStr;
    }

    const infoBefore = getLevelInfo(Math.max(0, (data.xp || 0) - xpGain));
    const infoAfter = getLevelInfo(data.xp || 0);
    saveData();
    try { getMomentoAudioCtx(); } catch (e) {}
    try { playRewardSound("complete"); } catch (e) {}
    showXPPopup(xpGain, task.task || "Task", infoAfter);
    updateXPDisplay();
    try { if (typeof applyActiveCosmetics === "function") applyActiveCosmetics(); } catch (e) {}
    triggerCompletionFx(infoAfter);
    if (infoAfter.levelIndex > infoBefore.levelIndex) {
        checkAndUnlockRewards(infoAfter.levelIndex);
        showLevelUp(infoAfter.rank);
        playRewardSound("levelup");
    }
}

function triggerCompletionFx(levelInfo) {
    if (typeof isOldManMode === "function" && isOldManMode()) return;
    const tier = (levelInfo && levelInfo.rank) ? String(levelInfo.rank).split(" ")[0].toLowerCase() : "starter";
    document.body.classList.remove("fx-complete");
    void document.body.offsetWidth;
    document.body.classList.add("fx-complete", "rank-" + tier);
    setTimeout(() => document.body.classList.remove("fx-complete"), 700);
}

function spawnXpParticles(count) {
    if (typeof isOldManMode === "function" && isOldManMode()) return;
    count = count || 12;
    const layer = document.createElement("div");
    layer.className = "xp-particle-layer";
    document.body.appendChild(layer);
    for (let i = 0; i < count; i++) {
        const p = document.createElement("div");
        p.className = "xp-particle";
        p.style.left = (35 + Math.random() * 30) + "vw";
        p.style.bottom = (10 + Math.random() * 25) + "vh";
        p.style.background = ["#6c5ce7", "#00cec9", "#f9ca24", "#fd79a8"][i % 4];
        p.style.animationDelay = (Math.random() * 0.35) + "s";
        p.style.setProperty("--dx", ((Math.random() - 0.5) * 140) + "px");
        layer.appendChild(p);
    }
    setTimeout(() => { try { layer.remove(); } catch (e) {} }, 1800);
}

function showXPPopup(xpGain, taskName, levelInfo) {
    if (typeof isOldManMode === "function" && isOldManMode()) return;
    try {
        const existing = document.getElementById("xp-popup");
        if (existing) existing.remove();

        levelInfo = levelInfo || getLevelInfo(data.xp || 0);
        const safeName = String(taskName == null ? "Task" : taskName)
            .replace(/&/g, "&amp;")
            .replace(/</g, "&lt;")
            .replace(/>/g, "&gt;")
            .replace(/"/g, "&quot;");
        const progress = Math.max(0, Math.min(100, Math.round((Number(levelInfo.progress) || 0) * 100)));
        const popup = document.createElement("div");
        popup.id = "xp-popup";
        popup.className = "xp-popup";
        popup.innerHTML = `
        <div class="xp-popup-content">
            <div class="xp-popup-emoji">🎉</div>
            <div class="xp-popup-title">Task Completed!</div>
            <div class="xp-popup-task">${safeName}</div>
            <div class="xp-popup-gain">+${xpGain} XP</div>
            <div class="xp-popup-rank">${levelInfo.rank || ""}</div>
            <div class="xp-popup-stats">Streak: ${data.streak || 0} 🔥 &nbsp;•&nbsp; Total XP: ${data.xp || 0}</div>
            <div class="xp-bar-wrap"><div class="xp-bar-fill" style="width:${progress}%"></div></div>
            <div class="xp-bar-label">${levelInfo.currentXP || 0} / ${levelInfo.needed || 0} to next</div>
            <button type="button" class="xp-popup-btn" onclick="var el=document.getElementById('xp-popup');if(el)el.remove()">WOOHOO!</button>
        </div>`;
        document.body.appendChild(popup);

        if (typeof hasReward === "function" && hasReward("confetti") && data.confettiEnabled !== false && xpGain >= 60) {
            for (let i = 0; i < 24; i++) {
                const conf = document.createElement("div");
                conf.className = "confetti-piece";
                conf.style.left = (40 + Math.random() * 20) + "%";
                conf.style.background = ["#f9ca24", "#6c5ce7", "#00cec9", "#ff7675", "#20bf6b"][i % 5];
                conf.style.animationDelay = (Math.random() * 0.4) + "s";
                popup.appendChild(conf);
            }
        }
        if ((data.activeCosmetics || []).includes("cosmetic_particles") && typeof spawnXpParticles === "function") {
            spawnXpParticles(Math.min(30, 8 + Math.round(xpGain / 10)));
        }
    } catch (e) {
        console.error("showXPPopup failed", e);
        try { showToast(`+${xpGain} XP`, "info"); } catch (e2) {}
    }
}

function showLevelUp(rank) {
    if (typeof isOldManMode === "function" && isOldManMode()) return;
    const el = document.createElement("div");
    el.className = "levelup-toast";
    el.innerHTML = `<div class="levelup-emoji">⬆️</div><div>Level Up!</div><div class="levelup-rank">${rank}</div>`;
    document.body.appendChild(el);
    setTimeout(() => el.classList.add("show"), 30);
    setTimeout(() => { el.classList.remove("show"); setTimeout(() => el.remove(), 500); }, 3500);
    if (typeof playChime === "function") playChime();
}

function calcTaskXP(task) {
    const startM = timeToMinutes(task.start);
    const endM = timeToMinutes(task.end);
    let dur = endM > startM ? endM - startM : (endM + 1440 - startM);
    let base = Math.min(120, Math.max(25, Math.round(dur / 3) + 15));
    const cat = detectCategory(task.task || task.activity || "");
    let mult = 1;
    if (cat === "📚 Study/Work" || cat.includes("Study/Work")) mult = 2;
    else if (cat === "🏃 Exercise" || cat.includes("Exercise")) mult = 1.5;
    return Math.round(base * mult);
}

function isXPAwardedToday(task) {
    return !!task && !!task.xpAwarded && task.xpAwardedOn === new Date().toDateString();
}

function revokeXPForTask(task) {
    const xpLoss = task.xpAmount || calcTaskXP(task);
    const infoBefore = getLevelInfo(data.xp || 0);
    data.xp = Math.max(0, (data.xp || 0) - xpLoss);
    data.totalTasksCompleted = Math.max(0, (data.totalTasksCompleted || 0) - 1);
    task.xpAwarded = false;
    task.xpAmount = 0;
    const infoAfter = getLevelInfo(data.xp || 0);
    saveData();
    updateXPDisplay();
    const pill = document.getElementById("xp-pill");
    if (pill) {
        pill.classList.add("xp-pill-lost");
        setTimeout(() => pill.classList.remove("xp-pill-lost"), 600);
    }
    if (infoAfter.levelIndex < infoBefore.levelIndex) {
        showLevelDown(infoBefore.rank, infoAfter.rank);
        enforceLocksAfterXPChange();
    }
    return xpLoss;
}

function canCompleteTaskInOrder(day, task) {
    const tasks = data.schedules[day] || [];
    const startM = timeToMinutes(task.start);
    for (const t of tasks) {
        if (t === task || t.isSleep) continue;
        if (timeToMinutes(t.start) < startM && !t.completed) return false;
    }
    return true;
}

function showLevelDown(oldRank, newRank) {
    const existing = document.getElementById("leveldown-card");
    if (existing) existing.remove();
    const el = document.createElement("div");
    el.className = "leveldown-card";
    el.id = "leveldown-card";
    el.innerHTML = `
        <div class="leveldown-inner">
            <div class="leveldown-emoji">😬</div>
            <div class="leveldown-title">Uh oh…</div>
            <div class="leveldown-body">It looks like you unchecked some tasks.<br>
            You've dropped from <strong>${oldRank}</strong> to <strong>${newRank}</strong>.</div>
            <div class="leveldown-hint">Some features or themes may lock again until you climb back up.</div>
            <button class="xp-popup-btn" onclick="document.getElementById('leveldown-card').remove()">Got it</button>
        </div>`;
    document.body.appendChild(el);
    setTimeout(() => el.classList.add("show"), 30);
    playRewardSound("down");
}

function getDisplayFirstName() {
    try {
        const session = typeof getSession === "function" ? getSession() : null;
        if (session && session.username) return String(session.username).split(/[@\s]/)[0];
        if (currentUser && !String(currentUser).includes("-")) return String(currentUser).split(/[@\s]/)[0];
    } catch (e) {}
    return "there";
}

function buildWelcomeBackMessage() {
    const name = getDisplayFirstName();
    const today = new Date();
    today.setHours(0,0,0,0);
    const todos = data.todos || [];
    const incompleteTodos = todos.filter(t => !t.completed);
    const nearDue = incompleteTodos.filter(t => {
        if (!t.dueDate) return false;
        const due = new Date(t.dueDate + "T00:00:00");
        const diff = Math.floor((due - today) / 86400000);
        return diff >= 0 && diff <= 1;
    });
    const overdue = incompleteTodos.filter(t => {
        if (!t.dueDate) return false;
        const due = new Date(t.dueDate + "T00:00:00");
        return due < today;
    });

    
    let nearBlocks = 0;
    try {
        const dayName = typeof DAYS !== "undefined" ? DAYS[getTodayIndex()] : null;
        if (dayName && data.schedules && data.schedules[dayName]) {
            const nowM = new Date().getHours() * 60 + new Date().getMinutes();
            data.schedules[dayName].forEach(t => {
                if (t.isSleep || t.completed) return;
                const s = timeToMinutes(t.start);
                if (Math.abs(s - nowM) <= 180 || (s >= nowM && s - nowM <= 180)) nearBlocks++;
            });
        }
    } catch (e) {}

    
    let nearCal = 0;
    try {
        const iso = isoDate();
        const nowM = new Date().getHours() * 60 + new Date().getMinutes();
        (data.calendarEvents || []).forEach(ev => {
            if (ev.date !== iso || ev.missedPrompted) return;
            const s = timeToMinutes(ev.start || "00:00");
            const e = timeToMinutes(ev.end || "00:00");
            if (s - nowM <= 180 && e + 60 >= nowM) nearCal++;
        });
    } catch (e) {}

    
    if (nearDue.length || overdue.length || nearBlocks || nearCal) {
        const bits = [];
        if (incompleteTodos.length) bits.push(`${incompleteTodos.length} incomplete to-do${incompleteTodos.length>1?"s":""}`);
        if (nearDue.length) bits.push("items due today or tomorrow");
        if (overdue.length) bits.push(`${overdue.length} overdue`);
        if (nearBlocks || nearCal) bits.push("tasks nearing their time");
        return `Welcome back, ${name}! You have ${bits.join(", ")}, finish them fast and keep grinding!`;
    }
    return `Welcome back, ${name}!`;
}

function showWelcomeBack() {
    showToast(buildWelcomeBackMessage(), "info");
}

const _NETWORK_ERR_RE = /failed to fetch|networkerror|network request failed|load failed|fetch failed|err_internet_disconnected|err_network|authretryablefetcherror/i;

function isNetworkErrorLike(x) {
    try {
        if (!x) return false;
        const msg = typeof x === "string" ? x : ((x.name || "") + " " + (x.message || "") + " " + String(x));
        return _NETWORK_ERR_RE.test(msg);
    } catch (e) { return false; }
}

function showToast(msg, kind, opts) {
    opts = opts || {};
    try {
        if (typeof isOldManMode === "function" && isOldManMode()) {
            const m = String(arguments[0] || "");
            if (/\bXP\b|crate|level\s*up|rank up|booster|streak broken|keys?/i.test(m)) return;
        }
    } catch (e) {}

    if (isNetworkErrorLike(msg)) {
        console.warn("[toast suppressed]", msg);
        if (typeof navigator !== "undefined" && navigator.onLine === false) return;
        msg = "Couldn't reach the server right now. Your changes are saved on this device.";
        kind = "info";
    }
    document.querySelectorAll(".sync-toast").forEach(t => {
        t.classList.remove("show");
        try { t.remove(); } catch (e) {}
    });
    const el = document.createElement("div");
    el.className = "sync-toast" + (kind ? " toast-" + kind : "");
    el.textContent = msg;
    if (opts.action) {
        const btn = document.createElement("button");
        btn.type = "button";
        btn.className = "toast-action-btn";
        btn.textContent = opts.action.label;
        btn.addEventListener("click", (ev) => {
            ev.stopPropagation();
            try { opts.action.onClick(); } catch (e) {}
            try { el.remove(); } catch (e) {}
        });
        el.appendChild(btn);
    }
    el.style.zIndex = "2147483646";
    document.body.appendChild(el);
    setTimeout(() => el.classList.add("show"), 20);
    const ttl = (opts && opts.duration) ? Number(opts.duration) : 7000;
    setTimeout(() => { el.classList.remove("show"); setTimeout(() => el.remove(), 450); }, ttl);
}

const UNDO_LIMIT = 25;
const UNDO_STACK = [];

function undoCapture(label, restoreFn) {
    UNDO_STACK.push({ label, restore: restoreFn, at: Date.now() });
    if (UNDO_STACK.length > UNDO_LIMIT) UNDO_STACK.shift();
    showToast(`${label} · Undo`, "warn", {
        action: { label: "Undo", onClick: performUndo },
        duration: 8000
    });
}

function performUndo() {
    const entry = UNDO_STACK.pop();
    if (!entry) { showToast("Nothing to undo.", "info"); return; }
    try { entry.restore(); } catch (e) { console.warn("[undo] restore failed", e); }
    try { saveData(); } catch (e) {}
    try { renderCurrentDay(); } catch (e) {}
    showToast("Undone: " + entry.label, "success");
}

function enforceLocksAfterXPChange() {
    syncRewardsToLevel();
    if (typeof updateFeatureLocks === "function") updateFeatureLocks();
    if (typeof renderThemeSwatches === "function") renderThemeSwatches();
    if (typeof renderChimeSwatches === "function") renderChimeSwatches();
    const pref = data.preferredChime || "default";
    if (pref !== "default") {
        const ch = CHIME_CATALOG.find(x => x.id === pref);
        if (ch && !isChimeUnlocked(ch)) {
            data.preferredChime = "default";
            saveData();
            showToast("🔔 Chime locked again, switched to Classic", "info");
        }
    }
    const id = data.themeId || "purple";
    if (id === "purple") return;
    const theme = (typeof THEME_CATALOG !== "undefined")
        ? THEME_CATALOG.find(t => t.id === id) : null;
    if (theme && !isThemeUnlocked(theme)) {
        showThemeLockedPopup(theme);
    }
}

function showThemeLockedPopup(theme) {
    setThemeById("purple");
    if (document.getElementById("theme-locked-popup")) return;

    const unlocked = (typeof THEME_CATALOG !== "undefined")
        ? THEME_CATALOG.filter(t => t.id !== "purple" && isThemeUnlocked(t))
        : [];
    const picks = unlocked.slice(0, 6).map(t =>
        `<button type="button" class="theme-pick-btn" style="border-color:${t.color}"
            onclick="setThemeById('${t.id}');document.getElementById('theme-locked-popup').remove()">
            <span class="theme-pick-dot" style="background:${t.color}"></span>${t.name}
        </button>`
    ).join("");

    const el = document.createElement("div");
    el.id = "theme-locked-popup";
    el.className = "leveldown-card show";
    el.innerHTML = `
        <div class="leveldown-inner">
            <div class="leveldown-emoji">🎨🔒</div>
            <div class="leveldown-title">Theme locked</div>
            <div class="leveldown-body"><strong>${theme.name}</strong> needs a higher rank again.<br>
            Switched you to <strong>Purple</strong> automatically.</div>
            ${picks ? `<div class="leveldown-hint">Or pick another unlocked theme:</div>
            <div class="theme-pick-row">${picks}</div>` : ""}
            <button class="xp-popup-btn" style="margin-top:12px"
                onclick="document.getElementById('theme-locked-popup').remove()">OK</button>
        </div>`;
    document.body.appendChild(el);
}

function clawbackDayXP(day, opts) {
    return 0;
}

function clearDaySchedule(day) {
    const dayTasksBefore = JSON.parse(JSON.stringify(data.schedules[day] || []));
    const dataXpBefore = data.xp;
    clawbackDayXP(day);
    data.schedules[day] = [];
    saveData();
    updateXPDisplay();
    undoCapture(`🧹 Day "${day}" cleared`, () => {
        data.schedules[day] = dayTasksBefore;
        data.xp = dataXpBefore;
        saveData();
        updateXPDisplay();
        renderCurrentDay();
    });
}

function clearWeekSchedules() {
    let total = 0;
    const infoBefore = getLevelInfo(data.xp || 0);
    DAYS.forEach(day => {
        total += clawbackDayXP(day);
        data.schedules[day] = [];
    });
    saveData();
    updateXPDisplay();
    enforceLocksAfterXPChange();
    const infoAfter = getLevelInfo(data.xp || 0);
    if (infoAfter.levelIndex < infoBefore.levelIndex) {
        showLevelDown(infoBefore.rank, infoAfter.rank);
    }
    return total;
}

let _momentoAudioCtx = null;
function playBeepFallback() {
    try {
        const audio = new Audio("data:audio/wav;base64,UklGRnoGAABXQVZFZm10IBAAAAABAAEAQB8AAEAfAAABAAgAZGF0YQoGAACBhYqFbF1fdJivrJBhNjVgodDbq2EcBj+a2/LDciUFLIHO8tiJNwgZaLvt559NEAxQp+PwtmMcBjiR1/LMeSwFJHfH8N2QQAoUXrTp66hVFApGn+DyvmwhBTGH0fPTgjMGHm7A7+OZURE=");
        audio.volume = 0.35;
        const p = audio.play();
        if (p && p.catch) p.catch(() => {});
    } catch (e) {}
}

function getMomentoAudioCtx() {
    try {
        const AC = window.AudioContext || window.webkitAudioContext;
        if (!AC) return null;
        if (!_momentoAudioCtx || _momentoAudioCtx.state === "closed") {
            _momentoAudioCtx = new AC();
        }
        return _momentoAudioCtx;
    } catch (e) {
        return null;
    }
}

function getSfxVolumeScale(kind) {
    try {
        const s = (typeof getAppSettings === "function") ? getAppSettings() : {};
        const vols = (s && s.volumes) || {};
        let key = "complete";
        if (kind === "levelup" || kind === "fanfare" || kind === "victory") key = "levelup";
        else if (kind === "down") key = "down";
        else if (kind === "transition" || kind === "notif") key = "transition";
        else if (kind === "crate" || kind === "reward") key = "crate";
        else if (kind === "complete") key = "complete";
        const pct = vols[key] != null ? Number(vols[key]) : 100;
        return Math.max(0, Math.min(5, pct / 100));
    } catch (e) { return 1; }
}

function playRewardSound(kind, forcePreview) {
    if (typeof isOldManMode === "function" && isOldManMode()) return;
    if (!forcePreview && data.sfxEnabled === false && kind !== "down") return;
    if (!forcePreview && kind !== "down" && kind !== "complete" && kind !== "levelup" && !data.notificationsEnabled) return;
    if (kind === "levelup" && data.levelUpSoundEnabled === false && !forcePreview) return;
    let tone = kind;
    if (kind === "complete") {
        const pref = data.preferredChime || "default";
        if (pref !== "default") {
            const ch = CHIME_CATALOG.find(x => x.id === pref);
            if (ch && isChimeUnlocked(ch)) tone = pref;
        }
    }
    const volScale = getSfxVolumeScale(kind);

    const schedule = (ctx) => {
        if (!ctx) return;
        const now = ctx.currentTime;
        const playTone = (freq, startAt, dur, type, vol) => {
            try {
                const osc = ctx.createOscillator();
                const gain = ctx.createGain();
                osc.type = type || "sine";
                osc.frequency.setValueAtTime(freq, now + startAt);
                const v = Math.max(0.0001, (vol || 0.2) * volScale);
                gain.gain.setValueAtTime(v, now + startAt);
                gain.gain.exponentialRampToValueAtTime(0.01, now + startAt + dur);
                osc.connect(gain);
                gain.connect(ctx.destination);
                osc.start(now + startAt);
                osc.stop(now + startAt + dur);
            } catch (e) {}
        };
        if (tone === "levelup" || tone === "fanfare") {
            playTone(523.25, 0, 0.15, "sine", 0.25);
            playTone(659.25, 0.12, 0.15, "sine", 0.25);
            playTone(783.99, 0.24, 0.25, "sine", 0.3);
            playTone(1046.5, 0.4, 0.35, "triangle", 0.22);
        } else if (tone === "victory") {
            playTone(784, 0, 0.12, "square", 0.12);
            playTone(988, 0.1, 0.12, "square", 0.12);
            playTone(1175, 0.2, 0.25, "sine", 0.18);
        } else if (tone === "chill") {
            playTone(440, 0, 0.2, "sine", 0.15);
            playTone(554, 0.15, 0.3, "sine", 0.12);
        } else if (tone === "down") {
            playTone(400, 0, 0.2, "sawtooth", 0.12);
            playTone(300, 0.15, 0.25, "sawtooth", 0.1);
        } else if (tone === "crystal") {
            playTone(1046.5, 0, 0.08, "sine", 0.2);
            playTone(1318.5, 0.08, 0.1, "sine", 0.18);
            playTone(1568, 0.16, 0.2, "triangle", 0.15);
        } else if (tone === "drum") {
            playTone(80, 0, 0.08, "square", 0.25);
            playTone(60, 0.05, 0.12, "sawtooth", 0.15);
        } else if (tone === "sparkle") {
            playTone(1200, 0, 0.06, "sine", 0.12);
            playTone(1500, 0.07, 0.06, "sine", 0.12);
            playTone(1800, 0.14, 0.06, "sine", 0.1);
            playTone(2100, 0.21, 0.15, "triangle", 0.1);
        } else if (tone === "chime_crate_prism" || tone === "prism") {
            playTone(880, 0, 0.08, "sine", 0.18);
            playTone(1108, 0.08, 0.08, "triangle", 0.16);
            playTone(1318, 0.16, 0.1, "sine", 0.16);
            playTone(1760, 0.26, 0.18, "triangle", 0.14);
            playTone(2217, 0.38, 0.22, "sine", 0.12);
        } else if (tone === "chime_crate_thunder" || tone === "thunder") {
            playTone(90, 0, 0.12, "sawtooth", 0.28);
            playTone(60, 0.08, 0.18, "square", 0.2);
            playTone(120, 0.2, 0.15, "sawtooth", 0.15);
            playTone(200, 0.3, 0.2, "triangle", 0.1);
        } else {
            playTone(587.33, 0, 0.12, "sine", 0.22);
            playTone(880, 0.12, 0.22, "sine", 0.18);
        }
    };

    try {
        const ctx = getMomentoAudioCtx();
        if (!ctx) {
            playBeepFallback();
            return;
        }
        if (ctx.state === "suspended") {
            ctx.resume().then(() => schedule(ctx)).catch(() => playBeepFallback());
        } else {
            schedule(ctx);
        }
    } catch (e) {
        try { playBeepFallback(); } catch (e2) {}
    }
}

function updateXPDisplay() {
    const info = getLevelInfo(data.xp || 0);
    const pct = Math.round((info.progress || 0) * 100);
    const toNext = Math.max(0, info.needed - info.currentXP);
    const rankEl = document.getElementById("xp-pill-rank");
    const fillEl = document.getElementById("xp-pill-fill");
    const pctEl = document.getElementById("xp-pill-pct");
    if (rankEl) {
        const custom = (data.customRankTitle || "").trim();
        const flair = (data.profileFlair || "").trim();
        const base = custom ? custom : info.rank;
        rankEl.textContent = flair ? (flair + " " + base) : base;
    }
    if (fillEl) {
        fillEl.style.width = "0%";
        void fillEl.offsetWidth;
        fillEl.style.width = Math.max(pct, pct > 0 ? pct : 0) + "%";
        fillEl.style.minWidth = pct > 0 ? "4px" : "0";
    }
    if (pctEl) pctEl.textContent = toNext > 0 ? `${toNext} left` : "MAX";
        const pill = document.getElementById("xp-pill");
    if (pill) {
        pill.title = `${info.rank}\n${info.currentXP}/${info.needed} XP this rank\n${toNext} XP left to next\nStreak ${data.streak || 0}🔥\nKeys ${data.crateKeys || 0}\nClick for full progress`;
        const hasLegend = typeof hasReward === "function" && hasReward("badge_legend");
        pill.classList.toggle("has-legend-badge", !!hasLegend);
    }
    try { updateCrateKeysBadge(); } catch (e) {}
    applyRankCosmetics(info);
}

const CLOCK_THEMES = [
    { id: "plain", name: "Plain", desc: "Bare numbers", atLevel: 0 },
    { id: "flap", name: "Page-turner", desc: "Flap-card digits", atLevel: 6 },
    { id: "digital", name: "Digital", desc: "Boxed mono readout", atLevel: 12 },
    { id: "analog", name: "Analog", desc: "Round face + hands", atLevel: 18 },
    { id: "stacked", name: "Stacked", desc: "Hour over minutes", atLevel: 24 },
    { id: "roman", name: "Roman", desc: "Roman numeral face", atLevel: 28 },
    { id: "station", name: "Station", desc: "Split-flap board", atLevel: 32 },
    { id: "orbit", name: "Orbit Ring", desc: "Time inside a ring", atLevel: 36 },
    { id: "binary", name: "Binary", desc: "Dot columns H:M", atLevel: 40 },
    { id: "chrono", name: "Chronograph", desc: "Bezel + subdial", atLevel: 44 },
    { id: "celestial", name: "Celestial", desc: "Starfield analog", crateOnly: true, crateId: "clock_crate_celestial" },
    { id: "crystal", name: "Crystal", desc: "Faceted digital frame", crateOnly: true, crateId: "clock_crate_crystal" },
    { id: "ember", name: "Ember", desc: "Warm flame accents", crateOnly: true, crateId: "clock_crate_ember" },
    { id: "voidgate", name: "Void Gate", desc: "Portal-ring analog", crateOnly: true, crateId: "clock_crate_voidgate" },
    { id: "aurora", name: "Aurora Arc", desc: "Gradient arc over time", crateOnly: true, crateId: "clock_crate_aurora" }
];

function getClockFormat() {
    try {
        if (data && (data.clockFormat === "24" || data.clockFormat === "12")) return data.clockFormat;
        const s = (typeof getAppSettings === "function") ? getAppSettings() : {};
        if (s.clockFormat === "24" || s.clockFormat === "12") return s.clockFormat;
    } catch (e) {}
    return "12";
}

function isClockThemeUnlocked(theme) {
    if (!theme) return false;
    if (theme.crateOnly || theme.crateId) {
        const id = theme.crateId || ("clock_crate_" + theme.id);
        return typeof isCrateUnlocked === "function" && isCrateUnlocked(id);
    }
    const info = getLevelInfo(data.xp || 0);
    return info.levelIndex >= (theme.atLevel || 0);
}

function _analogSvg(extraClass, decor) {
    decor = decor || "";
    return `<div class="analog-wrap ${extraClass || ""}">${decor}<svg viewBox="0 0 100 100" aria-hidden="true">
        <circle class="analog-face" cx="50" cy="50" r="42"/>
        <g class="analog-ticks">${[0,30,60,90,120,150,180,210,240,270,300,330].map(function(a){
            var rad = (a - 90) * Math.PI / 180;
            var x1 = 50 + Math.cos(rad) * 34;
            var y1 = 50 + Math.sin(rad) * 34;
            var x2 = 50 + Math.cos(rad) * 40;
            var y2 = 50 + Math.sin(rad) * 40;
            return '<line class="analog-tick" x1="'+x1+'" y1="'+y1+'" x2="'+x2+'" y2="'+y2+'"/>';
        }).join("")}</g>
        <line class="analog-hour" id="analog-hour" x1="50" y1="50" x2="50" y2="30"/>
        <line class="analog-minute" id="analog-minute" x1="50" y1="50" x2="50" y2="20"/>
        <line class="analog-second" id="analog-second" x1="50" y1="50" x2="50" y2="16"/>
        <circle class="analog-hub" cx="50" cy="50" r="3"/>
    </svg></div>`;
}

function buildClockShell(type) {
    const clock = document.getElementById("live-clock");
    if (!clock) return;
    const fmt = getClockFormat();
    clock.className = "live-clock clock-type-" + type;
    clock.setAttribute("data-clock-type", type);
    clock.setAttribute("data-clock-format", fmt);
    const am = fmt === "24" ? "" : "AM";

    if (type === "analog") {
        clock.innerHTML = _analogSvg("");
        return;
    }
    if (type === "roman") {
        clock.innerHTML = _analogSvg("analog-roman",
            '<text class="roman-mark" x="50" y="18" text-anchor="middle" dominant-baseline="middle">XII</text>' +
            '<text class="roman-mark" x="82" y="52" text-anchor="middle">III</text>' +
            '<text class="roman-mark" x="50" y="88" text-anchor="middle">VI</text>' +
            '<text class="roman-mark" x="18" y="52" text-anchor="middle">IX</text>');
        clock.innerHTML = `<div class="analog-wrap analog-roman"><svg viewBox="0 0 100 100" aria-hidden="true">
            <circle class="analog-face" cx="50" cy="50" r="42"/>
            <text class="roman-mark" x="50" y="20" text-anchor="middle" fill="var(--muted-color)" font-size="8" font-family="Georgia,serif">XII</text>
            <text class="roman-mark" x="80" y="54" text-anchor="middle" fill="var(--muted-color)" font-size="8" font-family="Georgia,serif">III</text>
            <text class="roman-mark" x="50" y="88" text-anchor="middle" fill="var(--muted-color)" font-size="8" font-family="Georgia,serif">VI</text>
            <text class="roman-mark" x="20" y="54" text-anchor="middle" fill="var(--muted-color)" font-size="8" font-family="Georgia,serif">IX</text>
            <line class="analog-hour" id="analog-hour" x1="50" y1="50" x2="50" y2="30"/>
            <line class="analog-minute" id="analog-minute" x1="50" y1="50" x2="50" y2="20"/>
            <line class="analog-second" id="analog-second" x1="50" y1="50" x2="50" y2="16"/>
            <circle class="analog-hub" cx="50" cy="50" r="3"/>
        </svg></div>`;
        return;
    }
    if (type === "station") {
        clock.innerHTML =
            '<div class="station-clock">' +
            '<span class="station-cell" data-flap="h1">0</span>' +
            '<span class="station-cell" data-flap="h2">0</span>' +
            '<span class="station-colon">:</span>' +
            '<span class="station-cell" data-flap="m1">0</span>' +
            '<span class="station-cell" data-flap="m2">0</span>' +
            '<span class="station-ampm" data-flap="ampm">' + am + '</span></div>';
        return;
    }
    if (type === "binary") {
        clock.innerHTML = '<div class="binary-clock" data-flap="binary"></div>';
        return;
    }
    if (type === "celestial") {
        clock.innerHTML = _analogSvg("analog-celestial",
            '<span class="clock-decor star s1">✦</span><span class="clock-decor star s2">✧</span><span class="clock-decor star s3">✦</span>');
        return;
    }
    if (type === "voidgate") {
        clock.innerHTML = _analogSvg("analog-void",
            '<span class="clock-decor void-ring"></span>');
        return;
    }
    if (type === "plain") {
        clock.innerHTML = '<span class="plain-time" data-flap="time">12:00</span><span class="plain-ampm" data-flap="ampm">' + am + "</span>";
        return;
    }
    if (type === "aurora") {
        clock.innerHTML = '<div class="aurora-arc"></div><span class="plain-time" data-flap="time">12:00</span><span class="plain-ampm" data-flap="ampm">' + am + "</span>";
        return;
    }
    if (type === "digital" || type === "crystal" || type === "ember") {
        clock.innerHTML = '<div class="digital-frame frame-' + type + '"><span class="digital-readout" data-flap="time">12:00</span><span class="plain-ampm" data-flap="ampm">' + am + "</span></div>";
        return;
    }
    if (type === "stacked") {
        clock.innerHTML = '<div class="stacked-clock"><span class="stacked-h" data-flap="h">12</span><span class="stacked-m" data-flap="m">00</span><span class="plain-ampm" data-flap="ampm">' + am + "</span></div>";
        return;
    }
    if (type === "orbit") {
        clock.innerHTML = '<div class="orbit-clock"><span class="orbit-ring"></span><span class="orbit-time" data-flap="time">12:00</span><span class="plain-ampm" data-flap="ampm">' + am + "</span></div>";
        return;
    }
    if (type === "chrono") {
        clock.innerHTML = '<div class="chrono-clock"><span class="chrono-bezel"></span><span class="chrono-time" data-flap="time">12:00</span><span class="plain-ampm" data-flap="ampm">' + am + "</span></div>";
        return;
    }
    clock.innerHTML = `
      <div class="flap-digit" data-flap="h1"><span class="flap-card">1</span></div>
      <div class="flap-digit" data-flap="h2"><span class="flap-card">2</span></div>
      <div class="flap-colon">:</div>
      <div class="flap-digit" data-flap="m1"><span class="flap-card">0</span></div>
      <div class="flap-digit" data-flap="m2"><span class="flap-card">0</span></div>
      <div class="flap-ampm" data-flap="ampm">${am}</div>`;
}

function applyClockTheme(themeId, opts) {
    opts = opts || {};
    const theme = CLOCK_THEMES.find(function (t) { return t.id === themeId; }) || CLOCK_THEMES[0];
    if (!opts.force && !isClockThemeUnlocked(theme)) {
        if (typeof showToast === "function") {
            showToast(theme.crateOnly ? "🔒 Unlock this clock from crates first" : "🔒 Rank up to unlock this clock", "warn");
        }
        return;
    }
    data.clockTheme = theme.id;
    try { localStorage.setItem("MOMENTO_CLOCK_THEME", theme.id); } catch (e) {}
    buildClockShell(theme.id);
    _lastFlapTime = "";
    try { if (typeof updateClock === "function") updateClock(); } catch (e) {}
    try { if (typeof saveData === "function") saveData(); } catch (e) {}
    try { renderClockThemePicker(); } catch (e) {}
    if (opts.toast && typeof showToast === "function") showToast("Clock: " + theme.name, "success");
}

function renderClockThemePicker() {
    const box = document.getElementById("clock-theme-list");
    if (!box) return;
    const active = data.clockTheme || "plain";
    const fmt = getClockFormat();
    const sample = fmt === "24" ? "14:35" : "2:35";
    const ampm = fmt === "24" ? "" : " PM";
    box.innerHTML = CLOCK_THEMES.map(function (t) {
        const unlocked = isClockThemeUnlocked(t);
        const isActive = active === t.id;
        let need = "Crate";
        if (!t.crateOnly && typeof LEVEL_TABLE !== "undefined" && LEVEL_TABLE[t.atLevel]) {
            need = LEVEL_TABLE[t.atLevel].rank;
        } else if (!t.crateOnly) need = "Lv " + t.atLevel;
        let preview = "";
        if (t.id === "plain" || t.id === "aurora") {
            preview = '<div class="cts-preview preview-plain">' + sample + '<span class="cts-ampm">' + ampm.trim() + "</span></div>";
        } else if (t.id === "flap") {
            const chars = fmt === "24" ? ["1","4","3","5"] : ["2","3","5"];
            preview = '<div class="cts-preview preview-flap">' + chars.map(function (c) { return "<span>" + c + "</span>"; }).join("") + "</div>";
        } else if (t.id === "digital" || t.id === "crystal" || t.id === "ember") {
            preview = '<div class="cts-preview preview-digital frame-' + t.id + '">' + sample + ampm + "</div>";
        } else if (t.id === "stacked") {
            preview = '<div class="cts-preview preview-stacked"><span>2</span><span>35</span></div>';
        } else if (t.id === "orbit" || t.id === "chrono") {
            preview = '<div class="cts-preview preview-orbit">' + sample + "</div>";
        } else {
            preview = '<div class="cts-preview preview-analog"><svg viewBox="0 0 100 100"><circle cx="50" cy="50" r="44" fill="var(--surface)" stroke="var(--accent-color)" stroke-width="3"/><line x1="50" y1="50" x2="50" y2="26" stroke="var(--text-color)" stroke-width="3" stroke-linecap="round"/><line x1="50" y1="50" x2="74" y2="50" stroke="var(--accent-color)" stroke-width="2.5" stroke-linecap="round"/><circle cx="50" cy="50" r="3" fill="var(--accent-color)"/></svg></div>';
        }
        return '<button type="button" class="clock-type-swatch ' + (isActive ? "active" : "") + " " + (unlocked ? "" : "locked") + '"' +
            ' onclick="applyClockTheme(\'' + t.id + '\', { toast: true })" ' + (unlocked ? "" : "disabled") + ">" +
            preview +
            '<span class="cts-name">' + t.name + "</span>" +
            (unlocked ? "" : '<span class="cts-lock">🔒 ' + need + "</span>") +
            "</button>";
    }).join("");
}

function applyRankCosmetics(info) {

    info = info || getLevelInfo(data.xp || 0);
    const tier = String(info.rank || "Starter").split(" ")[0].toLowerCase().replace(/[^a-z]/g, "") || "starter";
    const tiers = ["starter","beginner","amateur","aboveaveragekid","skilled","expert","exemplar","master","legend","mythic","celestial"];
    document.body.classList.forEach(c => {
        if (c.startsWith("rank-")) document.body.classList.remove(c);
    });
    document.body.classList.add("rank-" + tier);
    document.body.setAttribute("data-rank", info.rank || "");
    document.body.setAttribute("data-rank-tier", tier);
    const pill = document.getElementById("xp-pill");
    if (pill) {
        pill.classList.forEach(c => { if (c.startsWith("rank-")) pill.classList.remove(c); });
        pill.classList.add("rank-" + tier);
    }
    const clock = document.getElementById("live-clock");
    if (clock) {
        const tid = data.clockTheme || "plain";
        
        try {
            buildClockShell(tid);
            _lastFlapTime = "";
            if (typeof updateClock === "function") updateClock();
        } catch (e) {
            try { applyClockTheme(tid, { force: true }); } catch (e2) {}
        }
    }
    const sidebar = document.getElementById("preset-sidebar");
    if (sidebar) {
        sidebar.classList.forEach(c => { if (c.startsWith("skin-")) sidebar.classList.remove(c); });
        if (info.levelIndex >= 40) sidebar.classList.add("skin-mythic");
        else if (info.levelIndex >= 20) sidebar.classList.add("skin-expert");
        else if (info.levelIndex >= 8) sidebar.classList.add("skin-amateur");
    }
}

function openProgressPanel() {
    if (typeof isOldManMode === "function" && isOldManMode()) { if (typeof showToast === "function") showToast("Hidden in Old man mode", "info"); return; }
    setTimeout(updateNowPlayingVisibility, 50);
    const panel = document.getElementById("progress-panel");
    if (!panel) return;
    syncRewardsToLevel();
    const info = getLevelInfo(data.xp || 0);
    const pct = Math.round((info.progress || 0) * 100);
    const have = data.xp || 0;
    const toNext = Math.max(0, info.needed - info.currentXP);

    document.getElementById("progress-rank-big").textContent = info.rank;
    document.getElementById("progress-xp-line").textContent = `${have} XP total  ·  ${toNext} XP to next`;
    document.getElementById("progress-bar-fill").style.width = pct + "%";
    document.getElementById("progress-bar-label").textContent =
        `${info.currentXP} / ${info.needed} XP this rank  (${pct}%)`;
    document.getElementById("progress-streak").textContent =
        `🔥 Streak: ${data.streak || 0} day${(data.streak||0)===1?"":"s"}`;

    const ranksEl = document.getElementById("ranks-ladder");
    if (ranksEl) {
        const rewardByLevel = {};
        (REWARD_CATALOG || []).forEach(r => {
            if (!rewardByLevel[r.atLevel]) rewardByLevel[r.atLevel] = [];
            rewardByLevel[r.atLevel].push(r);
        });
        ranksEl.innerHTML = LEVEL_TABLE.map((lv, i) => {
            const prev = i === 0 ? 0 : LEVEL_TABLE[i - 1].xpNeeded;
            const cost = lv.stepCost || (lv.xpNeeded - prev);
            const reached = have >= lv.xpNeeded;
            const working = have >= prev && have < lv.xpNeeded;
            const cls = reached ? "rank-done" : working ? "rank-current" : "rank-locked";
            const icon = reached ? "✓" : working ? "▶" : "·";
            const rewards = rewardByLevel[i] || [];
            let rewardHtml = `<span class="rank-reward-empty">-</span>`;
            if (rewards.length) {
                rewardHtml = rewards.map(r => {
                    const unlocked = isRewardUnlockedByRank(r);
                    return `<span class="rank-reward-chip ${unlocked ? "unlocked" : "locked"}" title="${r.desc}">
                        <span class="rank-reward-check">${unlocked ? "✓" : "🔒"}</span>
                        ${r.name}
                    </span>`;
                }).join("");
            }
            return `<div class="rank-row rank-row-merged ${cls}">
                <span class="rank-icon">${icon}</span>
                <div class="rank-info">
                    <span class="rank-name">${lv.rank}</span>
                    <span class="rank-meta">${cost} XP · ${lv.xpNeeded} total</span>
                </div>
                <div class="rank-reward-cell">${rewardHtml}</div>
            </div>`;
        }).join("");
    }
    panel.classList.remove("hidden");
    updateXPDisplay();
}

function reviewWindowDays() {
    const out = [];
    for (let offset = 6; offset >= 0; offset -= 1) {
        const d = new Date();
        d.setHours(12, 0, 0, 0);
        d.setDate(d.getDate() - offset);
        const dow = (d.getDay() + 6) % 7;
        out.push({
            day: DAYS[dow] || DAYS[0],
            date: d,
            iso: isoDate(d),
            isToday: offset === 0
        });
    }
    return out;
}

function isoFromDateString(s) {
    try {
        const d = new Date(s);
        if (!d || isNaN(d.getTime())) return "";
        return isoDate(d);
    } catch (e) { return ""; }
}

function logCompletion(task, done) {
    try {
        if (!task || task.isSleep || !task.task) return;
        if (!data.completionLog || typeof data.completionLog !== "object") data.completionLog = {};
        const key = isoDate();
        const id = String(task.task) + "|" + String(task.start || "");
        const kept = (data.completionLog[key] || []).filter(e => e && e.id !== id);
        if (done) kept.push({ id: id, t: String(task.task), h: parseInt(task.start, 10) || 0,
            c: detectCategory(task.task), m: blockLengthMinutes(task) || 0 });
        data.completionLog[key] = kept;
        const cutoff = new Date();
        cutoff.setDate(cutoff.getDate() - 60);
        const oldest = isoDate(cutoff);
        Object.keys(data.completionLog).forEach(k => { if (k < oldest) delete data.completionLog[k]; });
    } catch (e) {}
}

function computeInsights() {
    const log = (data.completionLog && typeof data.completionLog === "object") ? data.completionLog : {};
    const daysAgo = n => { const d = new Date(); d.setDate(d.getDate() - n); return isoDate(d); };
    const thisKeys = [0, 1, 2, 3, 4, 5, 6].map(daysAgo);
    const lastKeys = [7, 8, 9, 10, 11, 12, 13].map(daysAgo);
    const count = keys => keys.reduce((a, k) => a + (log[k] || []).length, 0);
    const catMins = {}, hours = {};
    thisKeys.forEach(k => (log[k] || []).forEach(e => {
        catMins[e.c || "Other"] = (catMins[e.c || "Other"] || 0) + (e.m || 0);
        hours[e.h] = (hours[e.h] || 0) + 1;
    }));
    return {
        thisDone: count(thisKeys),
        lastDone: count(lastKeys),
        timeByCat: Object.keys(catMins).map(n => ({ name: n, mins: catMins[n] })).sort((a, b) => b.mins - a.mins),
        peakHours: Object.keys(hours).map(h => ({ hour: Number(h), count: hours[h] })).sort((a, b) => b.count - a.count).slice(0, 3)
    };
}

function renderInsightsHtml(ins) {
    const fmt = m => m >= 60 ? Math.floor(m / 60) + "h " + (m % 60) + "m" : m + "m";
    const diff = ins.thisDone - ins.lastDone;
    const trend = (ins.thisDone === 0 && ins.lastDone === 0) ? "No completions in the last two weeks yet"
        : diff > 0 ? "↑ " + diff + " more than the week before"
        : diff < 0 ? "↓ " + (-diff) + " fewer than the week before"
        : "Same as the week before";
    const hours = ins.peakHours.length
        ? ins.peakHours.map(h => String(h.hour).padStart(2, "0") + ":00 (" + h.count + ")").join(" · ")
        : "Not enough data yet";
    const cats = ins.timeByCat.length
        ? ins.timeByCat.map(c => `<div class="review-cat-row"><span class="review-cat-name">${c.name}</span><span class="review-day-stats">${fmt(c.mins)}</span></div>`).join("")
        : `<div class="review-summary">Finish some blocks to see where your time goes.</div>`;
    return `<div class="review-insights">
        <div class="review-summary"><strong>Insights</strong><br>${ins.thisDone} blocks completed in the last 7 days. ${trend}.<br>Most productive hours: ${hours}</div>
        <div class="review-summary">Time by category (last 7 days)</div>${cats}
    </div>`;
}

const minToHHMM = m => String(Math.floor(m / 60)).padStart(2, "0") + ":" + String(m % 60).padStart(2, "0");

function computeGapSuggestions() {
    if (data.currentDay !== getTodayIndex()) return [];
    const day = DAYS[getTodayIndex()];
    const today = isoDate();
    const toMin = t => { const p = String(t || "").split(":"); return Number(p[0]) * 60 + Number(p[1] || 0); };
    const busy = [];
    (data.schedules[day] || []).forEach(b => { if (b && b.start && b.end) busy.push([toMin(b.start), toMin(b.end)]); });
    (data.calendarEvents || []).forEach(ev => { if (ev && ev.date === today && ev.start && ev.end) busy.push([toMin(ev.start), toMin(ev.end)]); });
    busy.sort((a, b) => a[0] - b[0]);
    const gaps = [];
    let cursor = 7 * 60;
    busy.forEach(([s, e]) => { if (s > cursor) gaps.push([cursor, Math.min(s, 22 * 60)]); cursor = Math.max(cursor, e); });
    if (cursor < 22 * 60) gaps.push([cursor, 22 * 60]);

    const log = data.completionLog || {};
    const freq = {};
    Object.keys(log).forEach(k => (log[k] || []).forEach(e => {
        if (!e || !e.t) return;
        const f = freq[e.t] || (freq[e.t] = { t: e.t, count: 0, m: e.m || 30 });
        f.count++;
        if (e.m) f.m = e.m;
    }));
    const scheduled = new Set((data.schedules[day] || []).map(b => b && b.task).filter(Boolean));
    const routine = Object.values(freq).filter(f => !scheduled.has(f.t)).sort((a, b) => b.count - a.count);

    const out = [];
    gaps.forEach(([s, e]) => {
        const len = e - s;
        if (len < 30) return;
        const pick = routine.find(f => f.m > 0 && f.m <= len && !out.some(o => o.task === f.t));
        if (!pick) return;
        out.push({ task: pick.t, start: minToHHMM(s), end: minToHHMM(s + pick.m) });
    });
    return out.slice(0, 3);
}

let _gapSuggestions = [];
function renderGapSuggestions() {
    const box = document.getElementById("gap-suggestions");
    if (!box) return;
    _gapSuggestions = computeGapSuggestions();
    if (!_gapSuggestions.length) { box.innerHTML = ""; return; }
    box.innerHTML = `<div class="review-summary"><strong>Suggested for your free time</strong></div>` +
        _gapSuggestions.map((g, i) =>
            `<button type="button" class="add-block-btn" onclick="acceptGapSuggestion(${i})">+ ${g.start}–${g.end} · ${fxEscapeHtml(g.task)}</button>`
        ).join("");
}

function acceptGapSuggestion(i) {
    const g = _gapSuggestions[i];
    if (!g) return;
    const day = DAYS[getTodayIndex()];
    data.schedules[day] = data.schedules[day] || [];
    data.schedules[day].push({ start: g.start, end: g.end, task: g.task, completed: false });
    saveData();
    renderTasks();
    renderProgressTracker();
    if (typeof showToast === "function") showToast("Added " + g.task, "success");
}

function computeWeeklyReview() {
    const win = reviewWindowDays();
    const todayIso = isoDate();
    let totalBlocks = 0;
    let completedBlocks = 0;
    let xpFromWeek = 0;
    const perDay = {};
    const catDone = {};
    const catTotal = {};

    win.forEach(function (w) {
        const tasks = (data.schedules[w.day] || []).filter(t => t && t.task && !t.isSleep);
        const total = tasks.length;
        let done = 0;
        tasks.forEach(function (t) {
            const cat = detectCategory(t.task || "");
            catTotal[cat] = (catTotal[cat] || 0) + 1;
            const doneOn = t.completed ? (isoFromDateString(t.xpAwardedOn) || todayIso) : "";
            if (doneOn && doneOn === w.iso) {
                done++;
                catDone[cat] = (catDone[cat] || 0) + 1;
                if (t.xpAmount) xpFromWeek += t.xpAmount;
            }
        });
        totalBlocks += total;
        completedBlocks += done;
        perDay[w.day] = {
            day: w.day,
            iso: w.iso,
            dateLabel: w.date.toLocaleDateString(undefined, { month: "short", day: "numeric" }),
            total: total,
            done: done,
            pct: total > 0 ? Math.round((done / total) * 100) : 0,
            isToday: w.isToday
        };
    });

    const planned = win.map(w => perDay[w.day]).filter(d => d && d.total > 0);
    let bestDays = [];
    let worstDays = [];
    let bestPct = -1;
    let worstPct = 101;
    planned.forEach(function (d) {
        if (d.pct > bestPct) { bestPct = d.pct; bestDays = [d]; }
        else if (d.pct === bestPct) bestDays.push(d);
        if (d.pct < worstPct) { worstPct = d.pct; worstDays = [d]; }
        else if (d.pct === worstPct) worstDays.push(d);
    });

    const topCats = Object.keys(catTotal)
        .map(name => ({
            name,
            total: catTotal[name],
            done: catDone[name] || 0,
            pct: catTotal[name] > 0 ? Math.round(((catDone[name] || 0) / catTotal[name]) * 100) : 0
        }))
        .sort((a, b) => b.total - a.total)
        .slice(0, 5);

    const overallPct = totalBlocks > 0 ? Math.round((completedBlocks / totalBlocks) * 100) : 0;
    const levelInfo = getLevelInfo(data.xp || 0);

    let verdict;
    if (totalBlocks === 0) verdict = "📭 Nothing scheduled in the last 7 days yet.";
    else if (overallPct >= 90) verdict = "🔥 Outstanding week, you crushed it!";
    else if (overallPct >= 70) verdict = "💪 Solid week, keep the momentum going.";
    else if (overallPct >= 40) verdict = "🙂 Decent progress, a few gaps to tighten up.";
    else verdict = "📉 Tough week, let's reset and rebuild the routine.";

    return {
        perDay,
        dayList: win.map(w => perDay[w.day]).filter(Boolean),
        bestDays,
        worstDays,
        bestDay: bestDays.length ? bestDays[0].day : null,
        worstDay: worstDays.length ? worstDays[0].day : null,
        bestDone: bestDays.length ? bestDays[0].done : 0,
        bestTotal: bestDays.length ? bestDays[0].total : 0,
        bestPct: bestPct < 0 ? 0 : bestPct,
        worstPct: worstDays.length ? worstPct : 0,
        windowLabel: (win[0] && win[0].date ? win[0].date.toLocaleDateString(undefined, { month: "short", day: "numeric" }) : "") +
                     " – " + (win[win.length - 1] && win[win.length - 1].date ? win[win.length - 1].date.toLocaleDateString(undefined, { month: "short", day: "numeric" }) : ""),
        topCats,
        verdict,
        rank: levelInfo.rank,
        xp: data.xp || 0,
        streak: data.streak || 0,
        overallPct,
        completedBlocks,
        totalBlocks,
        xpFromWeek
    };
}

let _previewWeek = null;
let _previewDay = "Monday";

function generateSmartWeekFromIntent(prompt) {
    const intentKey = Object.keys(ANALYSER_INTENTS).find(k => ANALYSER_INTENTS[k].prompt === prompt);
    const cfg = intentKey ? ANALYSER_INTENTS[intentKey].checks : {};
    const wanted = cfg.wantedCats && cfg.wantedCats.length ? cfg.wantedCats : ["📚 Study/Work", "🎮 Gaming/Relax"];
    const unwanted = cfg.unwantedCats || [];

    const CAT_BLOCKS = {
        "📚 Study/Work": [{ title: "Deep Work / Study Block", dur: 150 }, { title: "Focused Study Session", dur: 90 }],
        "🏃 Exercise": [{ title: "Workout / Training", dur: 60 }, { title: "Run / Cardio", dur: 45 }],
        "🎮 Gaming/Relax": [{ title: "Gaming / Free Time", dur: 90 }, { title: "Relax & Unwind", dur: 60 }]
    };
    const pickBlock = (cat) => {
        const opts = CAT_BLOCKS[cat] || [{ title: cat.replace(/^\S+\s*/, "") || "Free Block", dur: 60 }];
        return opts[Math.floor(Math.random() * opts.length)];
    };
    const fmt = (m) => `${String(Math.floor((m % 1440) / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;

    const week = {};
    DAYS.forEach(day => {
        const isWeekend = (day === "Saturday" || day === "Sunday");
        let cursor = 8 * 60;
        const blocks = [];
        const addBlock = (title, durMin) => {
            blocks.push({
                id: `block_${day.slice(0, 3)}_${Date.now()}_${blocks.length}`,
                task: title,
                start: fmt(cursor),
                end: fmt(cursor + durMin),
                completed: false
            });
            cursor += durMin;
        };

        addBlock("Morning Routine", 45);
        wanted.forEach(cat => {
            if (unwanted.includes(cat)) return;
            const b = pickBlock(cat);
            addBlock(b.title, b.dur);
        });
        addBlock("Lunch Break", 45);
        if (!unwanted.includes("📚 Study/Work") && !wanted.includes("📚 Study/Work") && !isWeekend) {
            const b = pickBlock("📚 Study/Work");
            addBlock(b.title, 90);
        }
        addBlock(isWeekend ? "Hobbies & Personal Time" : "Evening Review & Reset", 90);

        cursor = 23 * 60;
        addBlock("Sleep 😴", (cfg.minSleepHours || 8) * 60);

        week[day] = blocks;
    });

    return week;
}

async function applyAnalyserFix() {
    if (!_analyserIntent) return;
    const intent = ANALYSER_INTENTS[_analyserIntent];
    const label = intent.label || _analyserIntent;
    const checks = intent.checks || {};
    closeAnalyser();
    if (typeof showToast === "function") showToast("Generating week to match " + label + "…", "info");

    
    const currentWeek = {};
    (typeof DAYS !== "undefined" ? DAYS : []).forEach((d) => {
        currentWeek[d] = JSON.parse(JSON.stringify((data.schedules && data.schedules[d]) || []));
    });

    const goals = [];
    if (checks.minSleepHours) goals.push("sleep about " + checks.minSleepHours + "h+ per night (or overnight gap from last block to first next day)");
    if (checks.minWorkPct) goals.push("study/work around " + checks.minWorkPct + "%+ of waking blocks");
    if (checks.maxWorkPct != null) goals.push("study/work at most " + checks.maxWorkPct + "%");
    if (checks.minRelaxPct) goals.push("relax/gaming around " + checks.minRelaxPct + "%+");
    if (checks.minExercisePct) goals.push("exercise around " + checks.minExercisePct + "%+");

    const aiPrompt =
        "OUTPUT ONLY JSON: {\"reply\":string,\"done\":true,\"week\":{\"Monday\":[{\"task\",\"start\",\"end\",\"isSleep\"}],...\"Sunday\":[]}}.\n" +
        "Rebuild this person's FULL week to match a **" + label + "** intent.\n" +
        "Goals: " + (goals.join("; ") || "balanced day") + ".\n" +
        "Keep fixed commitments (school, classes, work shifts, named clubs) from the current week when possible.\n" +
        "Use HH:MM 24h times. Include Sleep blocks overnight when needed.\n" +
        "Do NOT ask questions. Return the complete week now.\n\n" +
        "Current week JSON:\n" + JSON.stringify(currentWeek).slice(0, 7000);

    let week = null;
    try {
        if (typeof callAiPlan === "function") {
            
            if (typeof _planSession !== "undefined") {
                _planSession = { phase: "editing", history: [], fixedNotes: "analyser regenerate: " + label, gen: Date.now() };
            }
            const result = await callAiPlan(aiPrompt);
            if (typeof _planSession !== "undefined") _planSession = null;
            if (result && result.week) week = result.week;
        }
    } catch (e) {
        console.warn("analyser AI", e);
        if (typeof _planSession !== "undefined") _planSession = null;
    }

    if (!week) {
        try {
            week = generateSmartWeekFromIntent(intent.prompt || label);
        } catch (e2) {
            if (typeof showToast === "function") showToast("Could not generate week: " + (e2.message || e2), "warn");
            return;
        }
    }

    if (typeof sanitizeWeekTimes === "function") week = sanitizeWeekTimes(week);
    if (typeof normalizeWeekDays === "function") week = normalizeWeekDays(week);
    if (typeof showFullWeekInPreview === "function") {
        showFullWeekInPreview(week);
    } else {
        _previewWeek = week;
        window._previewWeek = week;
    }
    window._previewReadyToAccept = true;
    window._previewApplyAllDays = true;
    window._previewRoutineLabel = "Analyser: " + label;
    if (typeof setPreviewFooterMode === "function") setPreviewFooterMode("full");
    _previewDay = "Monday";
    if (typeof openPreview === "function") openPreview();
    else if (typeof document.getElementById("preview-modal") !== "undefined") {
        const m = document.getElementById("preview-modal");
        if (m) m.classList.remove("hidden");
    }
}

function setPreviewFooterMode(mode) {
    
    const keep = document.getElementById("preview-keep-btn");
    const edit = document.getElementById("preview-edit-btn");
    const cancel = document.getElementById("preview-cancel-btn");
    const hint = document.getElementById("preview-status-hint");
    if (cancel) cancel.style.display = "";
    if (mode === "full") {
        if (keep) keep.style.display = "";
        if (edit) edit.style.display = "";
        if (hint) hint.textContent = "Review your week, then accept when ready.";
        window._previewReadyToAccept = true;
    } else {
        if (keep) keep.style.display = "none";
        if (edit) edit.style.display = "none";
        if (hint) hint.textContent = "Add fixed times in the chat, or say no to auto-build.";
        window._previewReadyToAccept = false;
    }
}

function requestPreviewEdits() {
    try {
        if (typeof startWeekEditMode === "function") startWeekEditMode();
        else if (typeof _planSession !== "undefined") {
            if (!_planSession) _planSession = { phase: "editing", history: [], fixedNotes: "", gen: 0 };
            else _planSession.phase = "editing";
            try { _planSession.editContextWeek = window._previewWeek || _previewWeek || null; } catch (e) {}
        }
        window._previewReadyToAccept = true;
        if (typeof setPreviewFooterMode === "function") setPreviewFooterMode("full");
        if (typeof appendPreviewChat === "function") {
            appendPreviewChat("What should change? List every issue in one message.", "bot");
        }
        const input = document.getElementById("preview-chat-input");
        if (input) input.focus();
    } catch (e) { console.warn(e); }
}

function showFixedDraftInPreview(fixedWeek) {
    const dayNames = typeof DAYS !== "undefined" ? DAYS : ["Monday","Tuesday","Wednesday","Thursday","Friday","Saturday","Sunday"];
    if (typeof sanitizeWeekTimes === "function") fixedWeek = sanitizeWeekTimes(fixedWeek);
    const preview = {};
    dayNames.forEach((d) => {
        const blocks = (fixedWeek && fixedWeek[d]) ? fixedWeek[d] : [];
        preview[d] = (blocks || []).map((b) => {
            let start = String(b.start || "09:00").slice(0, 5);
            let end = String(b.end || "10:00").slice(0, 5);
            if (/^30:/.test(start) || parseInt(start, 10) > 23) start = "06:30";
            if (parseInt(end, 10) > 23) end = "14:30";
            return {
            task: b.task || b.name || "Fixed",
            start,
            end,
            isSleep: !!b.isSleep
        };
        });
    });
    _previewWeek = preview;
    window._previewWeek = preview;
    window._previewApplyAllDays = true;
    if (!_previewDay) _previewDay = dayNames[0];
    renderPreviewTabs();
    renderPreviewDay();
    const modal = document.getElementById("preview-modal");
    if (modal) modal.classList.remove("hidden");
    setPreviewFooterMode("draft");
    try { bindPreviewChat(); } catch (e) {}
}

function showFullWeekInPreview(week) {
    const dayNames = typeof DAYS !== "undefined" ? DAYS : ["Monday","Tuesday","Wednesday","Thursday","Friday","Saturday","Sunday"];
    if (typeof sanitizeWeekTimes === "function") week = sanitizeWeekTimes(week);
    const preview = {};
    dayNames.forEach((d) => {
        preview[d] = ((week && week[d]) || []).map((b) => {
            let start = String(b.start || "09:00").slice(0, 5);
            let end = String(b.end || "10:00").slice(0, 5);
            if (/^30:/.test(start)) start = "06:30";
            if (parseInt(start, 10) > 23) start = "06:30";
            if (parseInt(end, 10) > 23) end = "14:30";
            return {
            task: b.task || "Block",
            start,
            end,
            isSleep: !!b.isSleep
        };
        });
    });
    _previewWeek = preview;
    window._previewWeek = preview;
    window._previewApplyAllDays = true;
    window._previewRoutineLabel = "Personalised week (fixed + rules)";
    if (!_previewDay) _previewDay = dayNames[0];
    renderPreviewTabs();
    renderPreviewDay();
    const modal = document.getElementById("preview-modal");
    if (modal) modal.classList.remove("hidden");
    setPreviewFooterMode("full");
    try { bindPreviewChat(); } catch (e) {}
}

function openPreview() {
    
    try {
        if (typeof closeAiChat === "function") closeAiChat();
        else {
            const w = document.getElementById("ai-chat-widget");
            const win = document.getElementById("ai-chat-window");
            if (w) w.classList.remove("ai-chat-fullscreen");
            if (win) win.classList.add("chat-hidden");
        }
    } catch (e) {}
    if (window._previewWeek && typeof window._previewWeek === "object") {
        _previewWeek = window._previewWeek;
    }
    if (window._previewDay) _previewDay = window._previewDay;
    renderPreviewTabs();
    renderPreviewDay();
    const modal = document.getElementById("preview-modal");
    if (modal) modal.classList.remove("hidden");
    try { bindPreviewChat(); } catch (e) {}
}

let _previewChatBound = false;
function bindPreviewChat() {
    const send = document.getElementById("preview-chat-send");
    const input = document.getElementById("preview-chat-input");
    if (!send || !input) return;
    if (_previewChatBound) return;
    _previewChatBound = true;
    const go = () => {
        const text = (input.value || "").trim();
        if (!text) return;
        input.value = "";
        appendPreviewChat(text, "user");
        if (typeof processNLPIntent === "function") processNLPIntent(text);
    };
    send.onclick = go;
    input.onkeydown = (e) => { if (e.key === "Enter") { e.preventDefault(); go(); } };
}

function appendPreviewChat(msg, who) {
    const box = document.getElementById("preview-chat-messages");
    if (!box) return;
    const div = document.createElement("div");
    div.className = "preview-chat-msg " + (who === "user" ? "user" : "bot");
    if (who === "thinking") {
        div.className = "preview-chat-msg bot thinking";
        div.innerHTML = '<span class="ai-typing-dots" aria-label="Thinking"><span></span><span></span><span></span></span>';
    } else {
        div.innerHTML = String(msg)
            .replace(/\n/g, "<br>")
            .replace(/\*\*(.*?)\*\*/g, "<strong>$1</strong>");
    }
    box.appendChild(div);
    box.scrollTop = box.scrollHeight;
}

function syncPreviewFromPlan(week) {
    if (!week) return;
    _previewWeek = week;
    window._previewWeek = week;
    window._previewApplyAllDays = true;
    window._previewRoutineLabel = "Personalised week (fixed + rules)";
    if (!_previewDay) _previewDay = "Monday";
    renderPreviewTabs();
    renderPreviewDay();
    const modal = document.getElementById("preview-modal");
    if (modal) modal.classList.remove("hidden");
}

function closePreview() {
    const modal = document.getElementById("preview-modal");
    if (modal) modal.classList.add("hidden");
    _previewWeek = null;
    window._previewWeek = null;
    window._previewReadyToAccept = false;
    
    try {
        if (typeof _planAborted !== "undefined") _planAborted = true;
        if (typeof _planGenId !== "undefined") _planGenId += 1;
        if (typeof _planSession !== "undefined") _planSession = null;
        if (typeof window !== "undefined") {
            window._planSession = null;
            window._planAborted = true;
        }
    } catch (e) {}
    try {
        if (typeof appendMessage === "function") {
            appendMessage("assistant", "Week builder closed. Type help anytime.");
        }
    } catch (e) {}
}

function renderPreviewTabs() {
    const c = document.getElementById("preview-day-tabs");
    if (!c) return;
    c.innerHTML = "";
    DAYS.forEach(day => {
        const btn = document.createElement("button");
        btn.className = `builder-tab${day === _previewDay ? " active" : ""}`;
        btn.textContent = day.substring(0, 3);
        btn.onclick = () => { _previewDay = day; renderPreviewTabs(); renderPreviewDay(); };
        c.appendChild(btn);
    });
}

function renderPreviewDay() {
    const c = document.getElementById("preview-blocks");
    if (!c) return;
    if (!_previewWeek) {
        c.innerHTML = '<p class="theme-hint">No blocks yet. Add fixed times in the chat or use + Add below.</p>';
        return;
    }
    if (window._previewWeek && window._previewWeek[_previewDay]) {
        _previewWeek = window._previewWeek;
    }
    const tasks = Array.isArray(_previewWeek[_previewDay]) ? _previewWeek[_previewDay] : [];
    if (!tasks.length) {
        c.innerHTML = '<p class="theme-hint">No blocks on ' + (_previewDay || "this day") + ' yet. Use + Add or chat.</p>';
    } else {
        c.innerHTML = tasks.map((t, i) => {
            const start = String(t.start || "?").slice(0, 5);
            const end = String(t.end || "?").slice(0, 5);
            const task = String(t.task || "Block").replace(/"/g, "&quot;");
            return '<div class="preview-block-row" data-i="' + i + '">' +
                '<span class="preview-time">' + start + " - " + end + "</span>" +
                '<input type="text" value="' + task + '" data-i="' + i + '" class="preview-task-input" />' +
                '<button type="button" class="preview-del" data-i="' + i + '" title="Remove">✕</button>' +
                "</div>";
        }).join("");
        c.querySelectorAll(".preview-task-input").forEach((inp) => {
            inp.addEventListener("input", () => {
                const i = parseInt(inp.getAttribute("data-i"), 10);
                if (_previewWeek && _previewWeek[_previewDay] && _previewWeek[_previewDay][i]) {
                    _previewWeek[_previewDay][i].task = inp.value;
                    window._previewWeek = _previewWeek;
                }
            });
        });
        c.querySelectorAll(".preview-del").forEach((btn) => {
            btn.addEventListener("click", () => {
                const i = parseInt(btn.getAttribute("data-i"), 10);
                if (!_previewWeek || !_previewWeek[_previewDay]) return;
                _previewWeek[_previewDay].splice(i, 1);
                window._previewWeek = _previewWeek;
                renderPreviewDay();
            });
        });
    }
    try { bindPreviewManualAdd(); } catch (e) {}
}

let _previewAddBound = false;
function bindPreviewManualAdd() {
    const btn = document.getElementById("preview-add-btn");
    if (!btn || _previewAddBound) return;
    _previewAddBound = true;
    btn.addEventListener("click", () => {
        const day = _previewDay || (typeof DAYS !== "undefined" ? DAYS[0] : "Monday");
        if (!_previewWeek) {
            _previewWeek = {};
            (typeof DAYS !== "undefined" ? DAYS : [day]).forEach((d) => { _previewWeek[d] = []; });
        }
        if (!_previewWeek[day]) _previewWeek[day] = [];
        const start = (document.getElementById("preview-add-start") || {}).value || "16:00";
        const end = (document.getElementById("preview-add-end") || {}).value || "17:00";
        const name = ((document.getElementById("preview-add-name") || {}).value || "Block").trim() || "Block";
        _previewWeek[day].push({ task: name, start: String(start).slice(0, 5), end: String(end).slice(0, 5) });
        _previewWeek[day].sort((a, b) => String(a.start).localeCompare(String(b.start)));
        window._previewWeek = _previewWeek;
        const nameEl = document.getElementById("preview-add-name");
        if (nameEl) nameEl.value = "";
        renderPreviewDay();
    });
}

function keepPreview() {
    if (!_previewWeek) return;
    if (window._previewReadyToAccept === false) {
        if (typeof showToast === "function") showToast("Finish the week first, then accept", "info");
        return;
    }
    const dayNames = typeof DAYS !== "undefined" ? DAYS : Object.keys(_previewWeek);
    let totalBlocks = 0;
    dayNames.forEach((d) => { totalBlocks += ((_previewWeek[d] || []).length); });
    if (totalBlocks < 3) {
        if (typeof showToast === "function") showToast("Week looks empty. Add blocks or finish generation first.", "warn");
        return;
    }

    const applyAll = !!window._previewApplyAllDays;
    const todayIdx = typeof getTodayIndex === "function" ? getTodayIndex() : 0;
    const xpBefore = data.xp || 0;

    dayNames.forEach((day, i) => {
        if (!applyAll && i < todayIdx) return;
        const incoming = _previewWeek[day] || [];
        if (!incoming.length) return;

        const prev = (data.schedules[day] || []).slice();
        data.schedules[day] = incoming.map((t) => {
            const start = String(t.start || "09:00").slice(0, 5);
            const end = String(t.end || "10:00").slice(0, 5);
            const name = String(t.task || "Block");
            const match = prev.find((p) =>
                String(p.task || "").toLowerCase() === name.toLowerCase() &&
                p.start === start &&
                p.end === end
            );
            if (match && (match.completed || match.xpAwarded)) {
                return {
                    task: name,
                    start,
                    end,
                    completed: !!match.completed,
                    xpAwarded: !!match.xpAwarded,
                    xpAmount: match.xpAmount || 0,
                    keyGenerated: !!match.keyGenerated,
                    isSleep: !!(t.isSleep || match.isSleep),
                    notes: t.notes || match.notes || ""
                };
            }
            return {
                task: name,
                start,
                end,
                completed: false,
                xpAwarded: false,
                xpAmount: 0,
                keyGenerated: false,
                isSleep: !!t.isSleep,
                notes: t.notes || ""
            };
        });
    });

    data.appliedRoutine = window._previewRoutineLabel ||
        ("AI: " + ((typeof ANALYSER_INTENTS !== "undefined" && ANALYSER_INTENTS[_analyserIntent])
            ? ANALYSER_INTENTS[_analyserIntent].label
            : "Generated"));
    window._previewApplyAllDays = false;
    window._previewRoutineLabel = null;
    if ((data.xp || 0) < xpBefore) data.xp = xpBefore;
    saveData();
    renderCurrentDay();
    populatePresetMenus();
    if (typeof updateXPDisplay === "function") updateXPDisplay();
    closePreview();
    if (typeof showToast === "function") showToast("Week applied. Your XP was kept", "success");
    else if (typeof showSavedMessage === "function") showSavedMessage("Week applied");
}

function getHiddenBuiltIns() {
    if (!Array.isArray(data.hiddenBuiltInPresets)) data.hiddenBuiltInPresets = [];
    return data.hiddenBuiltInPresets;
}

function isBuiltInPreset(name) {
    return Object.prototype.hasOwnProperty.call(BUILT_IN_PRESETS, name);
}

function builtInPresetsRemoved() {
    return data.builtInPresetsRemoved !== false;
}

function syncBuiltInPresets() {
    const names = Object.keys(BUILT_IN_PRESETS);
    data.presets = data.presets || {};
    if (builtInPresetsRemoved()) {
        names.forEach(name => { delete data.presets[name]; });
        return;
    }
    names.forEach(name => {
        if (!data.presets[name]) data.presets[name] = convertPreset(BUILT_IN_PRESETS[name]);
    });
}

function isPresetHidden(name) {
    if (!isBuiltInPreset(name)) return false;
    if (builtInPresetsRemoved()) return true;
    return getHiddenBuiltIns().includes(name);
}

function hideBuiltInPreset(name) {
    if (!isBuiltInPreset(name)) return;
    const list = getHiddenBuiltIns();
    if (!list.includes(name)) list.push(name);
    data.hiddenBuiltInPresets = list;
    delete data.presets[name];
    saveData();
    renderPresetsManager();
    populatePresetMenus();
    showToast(`Hidden "${name}"`, "info");
}

function unhideBuiltInPreset(name) {
    if (!isBuiltInPreset(name)) return;
    data.hiddenBuiltInPresets = getHiddenBuiltIns().filter((n) => n !== name);
    delete data.presets[name];
    data.presets[name] = convertPreset(BUILT_IN_PRESETS[name]);
    saveData();
    renderPresetsManager();
    populatePresetMenus();
    showToast(`Restored "${name}"`, "info");
}

function restoreBuiltInPresets() {
    const names = Object.keys(BUILT_IN_PRESETS);
    data.builtInPresetsRemoved = false;
    data.hiddenBuiltInPresets = [];
    data.presets = data.presets || {};
    names.forEach(name => {
        delete data.presets[name];
        data.presets[name] = convertPreset(BUILT_IN_PRESETS[name]);
    });
    saveData();
    renderPresetsManager();
    populatePresetMenus();
    showToast(`📦 Restored ${names.length} built-in preset${names.length === 1 ? "" : "s"}`, "success");
    return names.length;
}

function removeBuiltInPresets() {
    const names = Object.keys(BUILT_IN_PRESETS);
    data.builtInPresetsRemoved = true;
    data.hiddenBuiltInPresets = [];
    names.forEach(name => { delete data.presets[name]; });
    saveData();
    renderPresetsManager();
    populatePresetMenus();
    showToast(`📦 Removed ${names.length} built-in preset${names.length === 1 ? "" : "s"}`, "info");
    return names.length;
}

function renderPresetsManager() {
    const listContainer = document.getElementById("presets-manager-list");
    if (!listContainer) return;

    data.presets = data.presets || {};
    listContainer.innerHTML = "";

    const builtInCount = Object.keys(BUILT_IN_PRESETS).length;
    const removed = builtInPresetsRemoved();
    const names = Object.keys(data.presets).filter((name) => !isPresetHidden(name));
    const hidden = getHiddenBuiltIns().filter((name) => isBuiltInPreset(name));

    const bar = document.createElement("div");
    bar.className = "preset-builtin-actions";
    bar.innerHTML = removed
        ? `<button type="button" class="preset-btn btn-create-scratch preset-restore-builtins" onclick="restoreBuiltInPresets()">
               📦 Restore Built-in Presets (${builtInCount})
           </button>`
        : `<button type="button" class="preset-btn btn-create-scratch preset-restore-builtins" onclick="removeBuiltInPresets()">
               📦 Remove Built-in Presets
           </button>`;
    listContainer.appendChild(bar);

    if (names.length === 0 && hidden.length === 0) {
        const empty = document.createElement("p");
        empty.className = "theme-hint";
        empty.textContent = "No custom presets saved.";
        listContainer.appendChild(empty);
        return;
    }

    names.forEach((name) => {
        const row = document.createElement("div");
        row.className = "preset-item-row";
        const safe = String(name).replace(/\\/g, "\\\\").replace(/'/g, "\\'");
        const builtIn = isBuiltInPreset(name);
        const actionBtn = builtIn
            ? `<button type="button" onclick="hideBuiltInPreset('${safe}')" class="btn-icon" title="Hide built-in preset">🙈</button>`
            : `<button type="button" onclick="deletePreset('${safe}')" class="btn-icon" title="Delete Preset">🗑️</button>`;
        const isRecurring = data.recurringRoutine === name;
        row.innerHTML = `
            <span>${builtIn ? "📦 " : ""}${name}${isRecurring ? "  🔁" : ""}</span>
            <div class="preset-item-actions">
                <button type="button" onclick="applyNamedPreset('${safe}')" class="btn-icon" title="Apply Preset">▶️</button>
                <button type="button" onclick="toggleRecurringRoutine('${safe}')" class="btn-icon" title="${isRecurring ? "Stop repeating weekly" : "Repeat weekly"}" aria-pressed="${isRecurring}">${isRecurring ? "🔁" : "⏺"}</button>
                ${actionBtn}
            </div>
        `;
        listContainer.appendChild(row);
    });

    if (hidden.length) {
        const section = document.createElement("div");
        section.className = "preset-hidden-section";
        section.innerHTML = `<p class="preset-hidden-label">Hidden built-ins</p>`;
        hidden.forEach((name) => {
            const row = document.createElement("div");
            row.className = "preset-item-row preset-item-hidden";
            const safe = String(name).replace(/\\/g, "\\\\").replace(/'/g, "\\'");
            row.innerHTML = `
                <span style="opacity:0.6">📦 ${name}</span>
                <div class="preset-item-actions">
                    <button type="button" onclick="unhideBuiltInPreset('${safe}')" class="btn-icon" title="Show again">👁️</button>
                </div>
            `;
            section.appendChild(row);
        });
        listContainer.appendChild(section);
    }
}

function getTodoXPValue(text) {
    const baseXP = 80;
    const textLower = String(text || "").toLowerCase();
    const matchesKeywords = (keywords) =>
        Array.isArray(keywords) && keywords.some((kw) => textLower.includes(String(kw).toLowerCase()));

    let xp = baseXP;
    if (matchesKeywords(CATEGORY_KEYWORDS["📚 Study/Work"])) {
        xp = Math.round(baseXP * 2);
    } else if (matchesKeywords(CATEGORY_KEYWORDS["🏃 Exercise"])) {
        xp = Math.round(baseXP * 1.75);
    } else if (matchesKeywords(CATEGORY_KEYWORDS["🍔 Food"])) {
        xp = Math.round(baseXP * 1.5);
    } else if (matchesKeywords(CATEGORY_KEYWORDS["🎮 Gaming/Relax"])) {
        xp = Math.round(baseXP * 1.25);
    }

    return xp + Math.min(30, Math.max(0, (data.streak || 0)));
}

function snapshotScheduleAsPreset(source) {
    const out = {};
    DAYS.forEach(day => {
        const list = Array.isArray(source && source[day]) ? source[day] : [];
        out[day] = dedupeBlockEntries(list
            .filter(b => b && !b.isSleep && (b.task || b.activity))
            .map(b => ({
                task: String(b.task || b.activity || "Block"),
                start: String(b.start || "09:00").slice(0, 5),
                end: String(b.end || "10:00").slice(0, 5),
                completed: false,
                xpAwarded: false,
                xpAmount: 0,
                keyGenerated: false,
                isSleep: false,
                notes: b.notes || ""
            })))
            .sort((a, b) => timeToMinutes(a.start) - timeToMinutes(b.start));
    });
    return out;
}

function uniquePresetName(name) {
    let out = name;
    let n = 2;
    while (Object.prototype.hasOwnProperty.call(BUILT_IN_PRESETS, out)) {
        out = name + " (" + n + ")";
        n++;
    }
    return out;
}

function saveCurrentAsPreset() {
    const input = document.getElementById("save-preset-input");
    const raw = input ? input.value.trim() : "";

    if (!raw) {
        alert("Please enter a name for your preset.");
        return;
    }

    const name = uniquePresetName(raw);
    data.presets[name] = snapshotScheduleAsPreset(data.schedules);
    saveData();
    renderPresetsManager();
    populatePresetMenus();
    closeScratchBuilder();
    if (input) input.value = "";
    if (name !== raw) {
        alert(`"${raw}" is a built-in preset name, so it was saved as "${name}".`);
    } else {
        alert(`Saved current schedule as "${name}"!`);
    }
}

function deletePreset(name) {
    if (Object.prototype.hasOwnProperty.call(BUILT_IN_PRESETS, name)) return alert("Built-in presets cannot be deleted.");
    if (confirm(`Are you sure you want to delete preset "${name}"?`)) {
        const presetBefore = JSON.parse(JSON.stringify(data.presets[name]));
        delete data.presets[name];
        saveData();
        renderPresetsManager();
        populatePresetMenus();
        undoCapture(`🗑️ Preset "${name}" deleted`, () => {
            data.presets[name] = presetBefore;
            saveData();
            renderPresetsManager();
            populatePresetMenus();
        });
    }
}

function toggleRecurringRoutine(name) {
    if (data.recurringRoutine === name) {
        data.recurringRoutine = null;
        showToast("Recurring routine cleared", "info");
    } else {
        if (!data.presets || !data.presets[name]) return alert("Preset not found.");
        data.recurringRoutine = name;
        data.appliedRoutine = name;
        showToast("Recurring routine: " + name, "success");
    }
    saveData();
    renderPresetsManager();
    renderCurrentDay();
}

function openScratchBuilder() {
    scratchPresetData = { Monday: [], Tuesday: [], Wednesday: [], Thursday: [], Friday: [], Saturday: [], Sunday: [] };
    activeBuilderDay = "Monday";
    document.getElementById("scratch-preset-title").value = "";
    renderBuilderTabs();
    renderBuilderTasks();
    document.getElementById("scratch-preset-modal").classList.remove("hidden");
}

function closeScratchBuilder() {
    document.getElementById("scratch-preset-modal").classList.add("hidden");
}

function renderBuilderTabs() {
    const container = document.getElementById("builder-day-tabs");
    if (!container) return;
    container.innerHTML = "";
    DAYS.forEach(day => {
        const btn = document.createElement("button");
        btn.className = `builder-tab ${day === activeBuilderDay ? "active" : ""}`;
        btn.textContent = day.substring(0, 3);
        btn.onclick = () => { activeBuilderDay = day; renderBuilderTabs(); renderBuilderTasks(); };
        container.appendChild(btn);
    });
}

function addSlotToScratchBuilder() {
    const start = document.getElementById("scratch-start").value;
    const end = document.getElementById("scratch-end").value;
    const task = document.getElementById("scratch-task-name").value.trim();

    if (!task) return alert("Please enter a task description.");

    scratchPresetData[activeBuilderDay].push({ start, end, task, completed: false });
    scratchPresetData[activeBuilderDay].sort((a, b) => timeToMinutes(a.start) - timeToMinutes(b.start));

    document.getElementById("scratch-task-name").value = "";
    renderBuilderTasks();
}

function removeSlotFromBuilder(index) {
    scratchPresetData[activeBuilderDay].splice(index, 1);
    renderBuilderTasks();
}

function renderBuilderTasks() {
    const container = document.getElementById("builder-tasks-container");
    if (!container) return;
    const tasks = scratchPresetData[activeBuilderDay] || [];

    if (tasks.length === 0) {
        container.innerHTML = `<p style="color:#aaa; font-size:0.8rem;">No slots added for ${activeBuilderDay} yet.</p>`;
        return;
    }

    container.innerHTML = tasks.map((t, idx) => `
        <div class="preset-item-row">
            <span><b>${fxEscapeHtml(t.start)} - ${fxEscapeHtml(t.end)}:</b> ${fxEscapeHtml(t.task)}</span>
            <button onclick="removeSlotFromBuilder(${idx})" class="btn-icon">✕</button>
        </div>
    `).join("");
}

function saveScratchPreset() {
    const field = document.getElementById("scratch-preset-title");
    const title = field ? field.value.trim() : "";
    if (!title) return alert("Please give your new preset a name.");

    const name = uniquePresetName(title);
    data.presets[name] = snapshotScheduleAsPreset(scratchPresetData);
    saveData();
    renderPresetsManager();
    populatePresetMenus();
    closeScratchBuilder();
    if (name !== title) {
        alert(`"${title}" is a built-in preset name, so it was saved as "${name}".`);
    } else {
        alert(`Successfully created preset "${name}"!`);
    }
}

document.addEventListener("input", event => {
    if (event.target.id === "daily-notes") {
        data.notes[DAYS[data.currentDay]] = event.target.value;
        saveData();
    }
});

document.addEventListener("keydown", event => {
    if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "z") {
        const tag = document.activeElement?.tagName;
        const typing = tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT";
        if (!typing) {
            event.preventDefault();
            performUndo();
        }
        return;
    }

    if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "s") {
        event.preventDefault();
        saveSchedule();
    }

    const tag = document.activeElement?.tagName;
    const typing = tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT";

    if (!typing) {
        if (event.key === "ArrowLeft") changeDay(-1);
        if (event.key === "ArrowRight") changeDay(1);
    }

    if (event.key === "Escape") {
        const sidebar = document.getElementById("preset-sidebar");
        if (sidebar && sidebar.classList.contains("open")) toggleSidebar();
        const tl = document.getElementById("timeline-page");
        if (tl && !tl.classList.contains("hidden")) closeTimelinePage();
        const prog = document.getElementById("progress-panel");
        if (prog && !prog.classList.contains("hidden")) closeProgressPanel();
        const crates = document.getElementById("crates-page");
        if (crates && crates.classList.contains("show")) closeCratesPage();
        const boosters = document.getElementById("boosters-page");
        if (boosters && boosters.classList.contains("show")) closeBoostersPage();
        const cal = document.getElementById("calendar-page");
        if (cal && cal.classList.contains("show")) closeCalendarPage();
        const settings = document.getElementById("app-settings-panel");
        if (settings && settings.classList.contains("show")) toggleAppSettings(false, true);
        const quests = document.getElementById("quests-panel");
        if (quests && quests.classList.contains("show")) closeQuestsPanel();
        const todo = document.getElementById("todo-drawer");
        if (todo && todo.classList.contains("show")) toggleTodoDrawer(false);
    }
});

document.addEventListener("click", (e) => {
    const sidebar = document.getElementById("preset-sidebar");
    const toggleBtn = document.getElementById("sidebar-toggle-btn");
    if (!sidebar || !sidebar.classList.contains("open")) return;

    if (e.target && e.target.closest && e.target.closest(".fx-select-menu")) return;

    if (!sidebar.contains(e.target) && (!toggleBtn || !toggleBtn.contains(e.target))) {
        toggleSidebar();
    }
});

function openMusicPage() {
    closeBackgroundModalsForPage("music-page");
    const page = document.getElementById("music-page");
    if (!page) return;
    page.classList.remove("hidden");
    const day = DAYS[getTodayIndex()];
    const now = new Date().getHours() * 60 + new Date().getMinutes();
    const active = (data.schedules[day] || []).find(t =>
        !t.completed && !t.isSleep &&
        timeToMinutes(t.start) <= now && now < timeToMinutes(t.end)
    );
    const label = document.getElementById("music-focus-task");
    if (label) label.textContent = active ? (active.task || "Untitled") : "No active block, free focus";
    if (active) {
        _focusTaskRef = { task: active, index: (data.schedules[day] || []).indexOf(active), day };
    }
    if (!_focusIsRunning && _focusSecondsLeft <= 0) {
        _focusIsBreak = false;
        _focusSecondsLeft = currentWorkMinutes() * 60;
        _focusQuestTick = 0;
    }
    updateFocusTimerDisplay();
    try { renderFocusStats(); } catch (e) {}
    renderMicroTasks();
    renderLocalTrackList();
    updateLocalRepeatButton();
    bindFocusLengthTriggers();
    updateNowPlayingVisibility();
    if (!navigator.onLine) {
        showToast("📡 Offline, local library still works", "info");
    }
}

function profileStorageKey(username) {
    return "Momento_profile_" + String(username || "").toLowerCase();
}

async function hashPassword(password, salt) {
    const enc = new TextEncoder();
    const keyMaterial = await crypto.subtle.importKey(
        "raw",
        enc.encode(password),
        "PBKDF2",
        false,
        ["deriveBits"]
    );
    const bits = await crypto.subtle.deriveBits(
        {
            name: "PBKDF2",
            salt: enc.encode(salt),
            iterations: 120000,
            hash: "SHA-256"
        },
        keyMaterial,
        256
    );
    return Array.from(new Uint8Array(bits))
        .map((b) => b.toString(16).padStart(2, "0"))
        .join("");
}

function loadAccounts() {
    try {
        return JSON.parse(localStorage.getItem(AUTH_ACCOUNTS_KEY) || "{}") || {};
    } catch {
        return {};
    }
}

function saveAccounts(accounts) {
    localStorage.setItem(AUTH_ACCOUNTS_KEY, JSON.stringify(accounts));
}

function getSession() {
    try {
        return JSON.parse(localStorage.getItem(AUTH_SESSION_KEY) || "null");
    } catch {
        return null;
    }
}

function isLocalProfile() {
    const s = getSession();

    if (s && s.username && (s.cloud === false || s.localFile === true)) return true;

    if (currentUser && typeof currentUser === "string" && !/^[0-9a-f-]{36}$/i.test(currentUser) && currentUser.length <= 24) {
        return true;
    }
    return false;
}

function setSession(session) {
    if (session) localStorage.setItem(AUTH_SESSION_KEY, JSON.stringify(session));
    else localStorage.removeItem(AUTH_SESSION_KEY);
}

let _resolvedCloudBase = null;

function listCloudCandidates() {
    const seen = new Set();
    const out = [];
    const add = (u) => {
        if (!u || typeof u !== "string") return;
        const base = u.trim().replace(/\/$/, "");
        if (!base || seen.has(base)) return;
        seen.add(base);
        out.push(base);
    };
    add(localStorage.getItem("MOMENTO_CLOUD_API"));
    add(typeof window !== "undefined" ? window.MOMENTO_CLOUD_API : "");
    add(localStorage.getItem("MOMENTO_MUSIC_API"));
    add(localStorage.getItem("MOMENTO_MUSIC_API"));
    add(sameOriginApiBase());
    add("http://127.0.0.1:8787");
    add("http://localhost:8787");
    return out;
}

function rememberCloudBase(base) {
    if (!base) return;
    _resolvedCloudBase = base.replace(/\/$/, "");
    try {
        localStorage.setItem("MOMENTO_CLOUD_API", _resolvedCloudBase);
    } catch (e) {}
}

function getCloudApiBase() {
    if (_resolvedCloudBase) return _resolvedCloudBase;
    return listCloudCandidates()[0] || "http://127.0.0.1:8787";
}

async function probeCloudBase(base) {
    try {
        const res = await fetch(base.replace(/\/$/, "") + "/api/health", {
            signal: AbortSignal.timeout(5000)
        });
        if (!res.ok) return false;
        const j = await res.json().catch(() => null);
        return !!(j && j.ok);
    } catch {
        return false;
    }
}

async function resolveCloudApiBase() {
    if (_resolvedCloudBase) {
        if (await probeCloudBase(_resolvedCloudBase)) return _resolvedCloudBase;
        _resolvedCloudBase = null;
    }
    const candidates = listCloudCandidates();
    for (const base of candidates) {
        if (await probeCloudBase(base)) {
            rememberCloudBase(base);
            return base;
        }
    }
    return candidates[0] || "http://127.0.0.1:8787";
}

async function cloudRequest(path, opts) {
    const base = (await resolveCloudApiBase()).replace(/\/$/, "");
    const isMobileVercel = typeof window !== "undefined" && window.location.hostname.includes("vercel");
    
    if (isMobileVercel) {
        console.log(`[cloudRequest] Mobile Vercel: Requesting ${base}${path}`);
    }
    
    let res;
    try {
        res = await fetch(base + path, {
            ...opts,
            headers: {
                "Content-Type": "application/json",
                ...(opts && opts.headers)
            },
            signal: AbortSignal.timeout(10000)
        });
    } catch (e) {
        if (isMobileVercel) {
            console.error(`[cloudRequest] Mobile Vercel fetch error:`, e.name, e.message);
        }
        throw e;
    }
    
    let body = null;
    try {
        body = await res.json();
    } catch {
        body = null;
    }
    
    if (!res.ok) {
        const detail = (body && (body.detail || body.error)) || `HTTP ${res.status}`;
        if (isMobileVercel) {
            console.error(`[cloudRequest] Mobile Vercel HTTP error: ${res.status} - ${detail}`);
        }
        const err = new Error(detail);
        err.status = res.status;
        err.body = body;
        err.url = base + path;
        throw err;
    }
    
    rememberCloudBase(base);
    return body;
}

async function tryCloudSignup(username, password) {
    try {
        const base = await resolveCloudApiBase();
        const isMobileVercel = typeof window !== "undefined" && window.location.hostname.includes("vercel");
        if (isMobileVercel) console.log("[auth] Mobile Vercel environment, cloud base:", base);
        
        return await cloudRequest("/api/auth/signup", {
            method: "POST",
            body: JSON.stringify({ username, password })
        });
    } catch (e) {
        if (e.status === 409) throw new Error("Username already taken on cloud server");
        
        const isNetworkError = 
            e.status === 404 ||
            e.status === 502 ||
            e.status === 503 ||
            e.status >= 500 ||
            e.name === "TimeoutError" ||
            e.name === "AbortError" ||
            e.message === "Failed to fetch" ||
            e.message === "NetworkError" ||
            e.message === "Network request failed";
        
        if (isNetworkError) {
            const isMobileVercel = typeof window !== "undefined" && window.location.hostname.includes("vercel");
            if (isMobileVercel) {
                console.error("[auth:mobile] Cloud signup failed on Vercel:", e.message, "status:", e.status);
                const detail = e.message.includes("timeout") || e.name === "TimeoutError" 
                    ? "server not responding"
                    : e.status ? `server error (${e.status})`
                    : "connection failed";
                console.log(`[auth:mobile] Cloud unavailable (${detail}), will create local account`);
            }
            console.warn("[auth] cloud signup unavailable, will use local:", e.message);
            return null;
        }
        throw e;
    }
}

async function tryCloudLogin(username, password) {
    try {
        const base = await resolveCloudApiBase();
        const isMobileVercel = typeof window !== "undefined" && window.location.hostname.includes("vercel");
        if (isMobileVercel) console.log("[auth] Mobile Vercel environment detected, cloud base:", base);
        
        return await cloudRequest("/api/auth/login", {
            method: "POST",
            body: JSON.stringify({ username, password })
        });
    } catch (e) {
        if (e.status === 401) throw new Error("Wrong password or no cloud account");
        
        const isNetworkError = 
            e.status === 404 ||
            e.status === 502 ||
            e.status === 503 ||
            e.status >= 500 ||
            e.name === "TimeoutError" ||
            e.name === "AbortError" ||
            e.message === "Failed to fetch" ||
            e.message === "NetworkError" ||
            e.message === "Network request failed";
        
        if (isNetworkError) {
            const isMobileVercel = typeof window !== "undefined" && window.location.hostname.includes("vercel");
            if (isMobileVercel) {
                console.error("[auth:mobile] Cloud login failed on Vercel:", e.message, "status:", e.status);
                const detail = e.message.includes("timeout") || e.name === "TimeoutError" 
                    ? "server not responding (timeout)"
                    : e.status ? `server error (${e.status})`
                    : "connection failed";
                console.log(`[auth:mobile] Will try local auth. Cloud issue: ${detail}`);
            }
            console.warn("[auth] cloud login unavailable, will try local:", e.message);
            return null;
        }
        throw e;
    }
}

async function tryCloudPull(token) {
    try {
        return await cloudRequest("/api/auth/data", {
            method: "GET",
            headers: { Authorization: "Bearer " + token }
        });
    } catch {
        return null;
    }
}

async function tryCloudPush(token, payload) {
    try {
        await cloudRequest("/api/auth/data", {
            method: "PUT",
            headers: { Authorization: "Bearer " + token },
            body: JSON.stringify({ data: payload })
        });
    } catch {
        
    }
}

async function authSignup(username, password) {

    const key = username.toLowerCase();
    if (!/^[a-z0-9_]{3,24}$/i.test(username)) {
        throw new Error("Use letters, numbers, underscore only (3-24 chars)");
    }
    if (!password || password.length < 4) {
        throw new Error("Password must be at least 4 characters");
    }

    try {
        const base = (localStorage.getItem("MOMENTO_MUSIC_API") || sameOriginApiBase() || "http://127.0.0.1:8787").replace(/\/$/, "");
        const res = await fetch(base + "/api/auth/signup", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ username: key, password }),
            signal: AbortSignal.timeout(4000),
        });
        let body = null;
        try { body = await res.json(); } catch (e) { body = null; }
        if (res.status === 409) {
            throw new Error("Username already taken on this device");
        }
        if (res.ok && body && body.token) {
            setSession({ username: key, token: body.token, cloud: false, localFile: true });
            rememberLocalAccount(key);
            currentUser = key;
            _remoteReady = true;
            const existing = readLocalUserPayload(key);
            if (existing && isMeaningfulAppData(existing)) {
                loadData();
            } else if (body.data && isMeaningfulAppData(body.data)) {
                applyProfileData(body.data);
            } else {
                migrateLegacyDataIfAny(key);
                loadData();
            }
            finishAuth();
            showToast("Local account created · saved on this PC", "info");
            return;
        }
        
        if (!res.ok) {
            console.warn("[Auth] local server signup failed, using browser storage:", res.status, body);
        }
    } catch (e) {
        if (e.message && e.message.includes("already taken")) throw e;
        console.warn("[Auth] local server unavailable, using browser storage:", e.message || e);
    }

    
    const accounts = loadAccounts();
    if (accounts[key]) throw new Error("Username already taken on this device");
    const salt = crypto.getRandomValues(new Uint8Array(16)).reduce((s, b) => s + b.toString(16).padStart(2, "0"), "");
    const passHash = await hashPassword(password, salt);
    accounts[key] = { salt, passHash, created: Date.now() };
    saveAccounts(accounts);
    setSession({ username: key, token: null, cloud: false });
    currentUser = key;
    const existingLocal = readLocalUserPayload(key);
    if (!(existingLocal && isMeaningfulAppData(existingLocal))) {
        resetToDefaultAppData();
    }
    migrateLegacyDataIfAny(key);
    loadData();
    finishAuth();
    showToast("Local account created on this device", "info");
}

async function authLogin(username, password) {
    
    const key = username.toLowerCase();
    if (!password) throw new Error("Enter your password");

    
    try {
        const base = (localStorage.getItem("MOMENTO_MUSIC_API") || sameOriginApiBase() || "http://127.0.0.1:8787").replace(/\/$/, "");
        const res = await fetch(base + "/api/auth/login", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ username: key, password }),
            signal: AbortSignal.timeout(4000),
        });
        let body = null;
        try { body = await res.json(); } catch (e) { body = null; }
        if (res.ok && body && body.token) {
            setSession({ username: key, token: body.token, cloud: false, localFile: true });
            rememberLocalAccount(key);
            currentUser = key;
            _remoteReady = true;
            loadData();
            const serverData = body.data;
            if (serverData && isMeaningfulAppData(serverData)) {
                const localBlocks = countScheduleBlocks(data.schedules);
                const serverBlocks = countScheduleBlocks(serverData.schedules);
                const localXp = Number(data.xp) || 0;
                const serverXp = Number(serverData.xp) || 0;
                if (serverXp > localXp || serverBlocks > localBlocks) {
                    applyProfileData(serverData);
                }
            }
            finishAuth();
            showWelcomeBack();
            return;
        }
        if (res.status === 401) {
            const msg = (body && body.error) || "";
            
            if (/wrong password/i.test(msg)) {
                throw new Error("Wrong password");
            }
            
            console.warn("[Auth] local file login rejected:", msg);
        }
    } catch (e) {
        
        if (e && e.message && /wrong password|already taken|enter your password/i.test(e.message)) {
            throw e;
        }
        console.warn("[Auth] local server unavailable, trying browser storage:", e.message || e);
    }

    
    const accounts = loadAccounts();
    const acc = accounts[key];
    if (!acc) {
        throw new Error("No local account found, use Sign up to create one on this device");
    }
    const passHash = await hashPassword(password, acc.salt);
    if (passHash !== acc.passHash) throw new Error("Wrong password");
    setSession({ username: key, token: null, cloud: false });
    currentUser = key;
    loadData();
    finishAuth();
    showWelcomeBack();
}

function migrateLegacyDataIfAny(username) {
    if (!username) return;
    try {
        const key = "momento_user_data_" + username;
        const profileKey = profileStorageKey(username);
        const guestRaw = localStorage.getItem(STORAGE_KEY);
        if (!guestRaw) return;
        const guest = JSON.parse(guestRaw);
        if (!isMeaningfulAppData(guest)) return;
        const existingRaw = localStorage.getItem(key) || localStorage.getItem(profileKey);
        const existing = existingRaw ? JSON.parse(existingRaw) : null;
        const merged = existing
            ? (typeof mergeAppData === "function" ? mergeAppData(existing, guest) : guest)
            : guest;
        const payload = JSON.stringify(merged);
        localStorage.setItem(key, payload);
        localStorage.setItem(profileKey, payload);
        localStorage.setItem(STORAGE_KEY, payload);
        console.log("[Momento] migrated guest data into account", username);
    } catch (e) {
        console.warn("[Momento] guest data migration failed", e);
    }
}

function openWeeklyReview() {
    setTimeout(updateNowPlayingVisibility, 50);
    const panel = document.getElementById("weekly-review-panel");
    const body = document.getElementById("weekly-review-body");
    if (!panel || !body) return;
    const r = computeWeeklyReview();
    const bestNames = (r.bestDays || []).map(d => d.day);
    const worstNames = (r.worstDays || []).map(d => d.day);
    const dayRows = (r.dayList || []).map(d => {
        const isBest = bestNames.indexOf(d.day) >= 0;
        const isWorst = worstNames.indexOf(d.day) >= 0;
        return `<div class="review-day-row ${isBest ? "review-best" : ""} ${isWorst ? "review-weak" : ""}">
            <span class="review-day-name">${d.day.slice(0, 3)}${isBest ? " ⭐" : ""}${isWorst ? " ·" : ""}</span>
            <div class="xp-bar-wrap small"><div class="xp-bar-fill" style="width:${d.pct}%"></div></div>
            <span class="review-day-stats">${d.done}/${d.total} · ${d.pct}%</span>
        </div>`;
    }).join("");

    const catRows = (r.topCats || []).map(c =>
        `<div class="review-cat-row">
            <span class="review-cat-name">${c.name}</span>
            <div class="xp-bar-wrap small"><div class="xp-bar-fill" style="width:${c.pct}%"></div></div>
            <span class="review-day-stats">${c.done}/${c.total}</span>
        </div>`
    ).join("");

    const bestLine = bestNames.length
        ? `<br>Best: <strong>${bestNames.join(", ")}</strong> (${r.bestPct}%)`
        : "";
    const worstLine = worstNames.length
        ? `<br>Needs work: <strong>${worstNames.join(", ")}</strong> (${r.worstPct}%)`
        : "";

    body.innerHTML = `
        <div class="review-verdict">${r.verdict}</div>
        <div class="review-hero">
            <div class="review-stat"><div class="review-stat-val">${r.rank}</div><div class="review-stat-label">Rank</div></div>
            <div class="review-stat"><div class="review-stat-val">${r.xp}</div><div class="review-stat-label">Total XP</div></div>
            <div class="review-stat"><div class="review-stat-val">${r.streak}🔥</div><div class="review-stat-label">Streak</div></div>
            <div class="review-stat"><div class="review-stat-val">${r.overallPct}%</div><div class="review-stat-label">Done</div></div>
        </div>
        <div class="review-summary">
            Last 7 days (${r.windowLabel})<br>
            <strong>${r.completedBlocks}</strong> of <strong>${r.totalBlocks}</strong> blocks completed
            ${r.xpFromWeek ? ` · <strong>+${r.xpFromWeek}</strong> XP from finishes` : ""}
            ${bestLine}
            ${worstLine}
        </div>
        <h4 class="review-section-title">By day</h4>
        <div class="review-days">${dayRows}</div>
        ${catRows ? `<h4 class="review-section-title">Categories</h4><div class="review-cats">${catRows}</div>` : ""}
    `;
    body.insertAdjacentHTML("beforeend", renderInsightsHtml(computeInsights()));
    panel.classList.remove("hidden");
}

function exportWeekToICS() {
    const pad = (n) => String(n).padStart(2, "0");
    const toICSDate = (d) =>
        d.getUTCFullYear() + pad(d.getUTCMonth() + 1) + pad(d.getUTCDate()) + "T" +
        pad(d.getUTCHours()) + pad(d.getUTCMinutes()) + "00Z";

    const today = new Date();
    const dayIdx = (today.getDay() + 6) % 7;
    const monday = new Date(today);
    monday.setHours(0, 0, 0, 0);
    monday.setDate(today.getDate() - dayIdx);

    const lines = [
        "BEGIN:VCALENDAR",
        "VERSION:2.0",
        "PRODID:-//Momento//Schedule//EN",
        "CALSCALE:GREGORIAN",
        "METHOD:PUBLISH"
    ];

    DAYS.forEach((dayName, i) => {
        const dayDate = new Date(monday);
        dayDate.setDate(monday.getDate() + i);
        const tasks = (data.schedules[dayName] || []).filter(t => !t.isSleep && t.task);
        tasks.forEach((t, ti) => {
            const [sh, sm] = (t.start || "09:00").split(":").map(Number);
            const [eh, em] = (t.end || "10:00").split(":").map(Number);
            const start = new Date(dayDate);
            start.setHours(sh || 0, sm || 0, 0, 0);
            const end = new Date(dayDate);
            end.setHours(eh || 0, em || 0, 0, 0);
            if (end <= start) end.setDate(end.getDate() + 1);
            const uid = `momento-${dayName}-${ti}-${start.getTime()}@local`;
            const summary = (t.task || "Block").replace(/[,;\\]/g, " ");
            const desc = (t.notes || "").replace(/[,;\\]/g, " ").replace(/\n/g, "\\n");
            lines.push("BEGIN:VEVENT");
            lines.push("UID:" + uid);
            lines.push("DTSTAMP:" + toICSDate(new Date()));
            lines.push("DTSTART:" + toICSDate(start));
            lines.push("DTEND:" + toICSDate(end));
            lines.push("SUMMARY:" + summary);
            if (desc) lines.push("DESCRIPTION:" + desc);
            if (t.completed) lines.push("STATUS:CONFIRMED");
            lines.push("END:VEVENT");
        });
    });

    lines.push("END:VCALENDAR");
    const blob = new Blob([lines.join("\r\n")], { type: "text/calendar;charset=utf-8" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = "momento-week.ics";
    document.body.appendChild(a);
    a.click();
    setTimeout(() => {
        URL.revokeObjectURL(a.href);
        a.remove();
    }, 500);
    showToast("📅 Week exported as .ics", "info");
}

function closeWeeklyReview() {
    setTimeout(updateNowPlayingVisibility, 50);
    const panel = document.getElementById("weekly-review-panel");
    if (panel) panel.classList.add("hidden");
}

let _musicVolume = 0.4;

let _streamPlaying = false;

let _localTracks = [];

let _localIndex = 0;

let _localPlaying = false;

let _localRepeat = false;

let _localShuffle = false;
let _localShuffleQueue = [];

function toggleLocalShuffle() {
    _localShuffle = !_localShuffle;
    _localShuffleQueue = [];
    updateLocalShuffleButton();
    try { showToast(_localShuffle ? "🔀 Shuffle on" : "Shuffle off", "info"); } catch (e) {}
}

function updateLocalShuffleButton() {
    try {
        const btn = document.getElementById("local-shuffle-btn");
        if (!btn) return;
        btn.textContent = _localShuffle ? "🔀 Shuffle: on" : "🔀 Shuffle: off";
        btn.setAttribute("aria-pressed", _localShuffle ? "true" : "false");
        btn.classList.toggle("is-on", _localShuffle);
    } catch (e) {}
}

/* Index of the track to play after the current one, or null to stop. */
function nextLocalIndex() {
    const n = _localTracks.length;
    if (!n) return null;
    if (_localShuffle) {
        if (!_localShuffleQueue.length) {
            if (!_localRepeat && _localShuffleQueue.length === 0 && _localShuffleCycleDone) return null;
            _localShuffleQueue = [];
            for (let i = 0; i < n; i++) if (i !== _localIndex) _localShuffleQueue.push(i);
            for (let i = _localShuffleQueue.length - 1; i > 0; i--) {
                const j = Math.floor(Math.random() * (i + 1));
                [_localShuffleQueue[i], _localShuffleQueue[j]] = [_localShuffleQueue[j], _localShuffleQueue[i]];
            }
            _localShuffleCycleDone = !_localRepeat;
        }
        return _localShuffleQueue.length ? _localShuffleQueue.shift() : null;
    }
    if (_localIndex < n - 1) return _localIndex + 1;
    return _localRepeat ? 0 : null;
}
let _localShuffleCycleDone = false;

function toggleLocalRepeat() {
    _localRepeat = !_localRepeat;
    updateLocalRepeatButton();
    try { showToast(_localRepeat ? "🔁 Repeat on - the library loops" : "Repeat off", "info"); } catch (e) {}
}

function updateLocalRepeatButton() {
    try {
        const btn = document.getElementById("local-repeat-btn");
        if (!btn) return;
        btn.textContent = _localRepeat ? "🔁 Repeat: on" : "🔁 Repeat: off";
        btn.setAttribute("aria-pressed", _localRepeat ? "true" : "false");
        btn.classList.toggle("is-on", _localRepeat);
    } catch (e) {}
}

let _npSource = null;

let _npLoop = false;

let _npTimer = null;

let _archivePlaying = false;

let _npWantVisible = false;

const LOCAL_MUSIC_DB = "Momento_local_music";

const LOCAL_MUSIC_STORE = "tracks";

function closeMusicPage() {
    const page = document.getElementById("music-page");
    if (page) page.classList.add("hidden");
    updateNowPlayingVisibility();
}

function toggleMusicDock() { openMusicPage(); }

function setMusicVolume(val) {
    const s = getAppSettings();
    const musicPct = (s && s.volumes && s.volumes.music != null) ? Number(s.volumes.music) : 100;
    const pct = Math.max(0, Math.min(500, Number(val)));
    _musicVolume = Math.max(0, (pct / 100) * (musicPct / 100));
    ["stream-audio", "local-audio"].forEach(id => {
        const a = document.getElementById(id);
        if (a) a.volume = _musicVolume;
    });
    setYouTubePlayerVolume(_musicVolume);
    const npVol = document.getElementById("np-volume");
    if (npVol) npVol.value = Math.round(_musicVolume * 100);
}

function isBlockingOverlayOpen() {
    const check = (id) => {
        const el = document.getElementById(id);
        if (!el) return false;
        if (el.classList.contains("hidden")) return false;
        if (el.style.display === "none") return false;
        return true;
    };
    if (check("todo-drawer")) return true;
    if (check("progress-panel")) return true;
    if (check("timeline-page")) return true;
    if (check("weekly-review-panel")) return true;
    if (check("focus-modal")) return true;
    if (check("block-detail-modal")) return true;
    if (check("theme-locked-popup")) return true;
    const side = document.getElementById("preset-sidebar") || document.getElementById("sidebar");
    if (side && side.classList.contains("open")) return true;
    return false;
}

function updateNowPlayingVisibility() {
    const bar = document.getElementById("now-playing-bar");
    if (!bar) return;
    
    const auth = document.getElementById("auth-screen");
    const onAuth = auth && !auth.classList.contains("hidden");
    if (_npWantVisible && !onAuth) {
        bar.classList.remove("hidden");
        bar.style.zIndex = "20040";
    } else {
        bar.classList.add("hidden");
    }
}

function applyMusicLoopState() {
    ["stream-audio", "local-audio"].forEach(id => {
        const a = document.getElementById(id);
        if (a) a.loop = !!_npLoop;
    });
    try {
        if (_ytPlayer && _ytPlayerReady && typeof _ytPlayer.setLoop === "function") {
            _ytPlayer.setLoop(!!_npLoop);
        }
    } catch (e) {}
    const btn = document.getElementById("np-loop-btn");
    if (btn) {
        btn.classList.toggle("active", !!_npLoop);
        btn.title = _npLoop ? "Repeat on (forever)" : "Repeat off";
        btn.setAttribute("aria-pressed", _npLoop ? "true" : "false");
    }
}

function toggleMusicLoop() {
    _npLoop = !_npLoop;
    applyMusicLoopState();
    try { showToast(_npLoop ? "🔁 Repeat on" : "Repeat off", "info"); } catch (e) {}
}
window.toggleMusicLoop = toggleMusicLoop;
window.applyMusicLoopState = applyMusicLoopState;

function showNowPlaying(title, artist, source) {
    applyMusicLoopState();
    const bar = document.getElementById("now-playing-bar");
    if (!bar) return;
    _npWantVisible = true;
    const t = document.getElementById("np-title");
    const a = document.getElementById("np-artist");
    if (t) t.textContent = title || "-";
    if (a) a.textContent = artist || (source === "local" ? "Local file" : "-");
    _npSource = source;
    updateNpPlayBtn();
    startNpTimer();
    updateNowPlayingVisibility();
}

function hideNowPlaying() {
    _npWantVisible = false;
    const bar = document.getElementById("now-playing-bar");
    if (bar) bar.classList.add("hidden");
    stopNpTimer();
    _npSource = null;
}

function updateNpPlayBtn() {
    const btn = document.getElementById("np-play-btn");
    if (!btn) return;
    const playing = _localPlaying || _streamPlaying || _archivePlaying;
    btn.textContent = playing ? "⏸" : "▶";
}

function toggleNowPlaying() {
    if (_npSource === "local") toggleLocalPlayByIndex(_localIndex);
    else if (_npSource === "archive" || _npSource === "youtube") toggleArchivePlay();
    updateNpPlayBtn();
}

function startNpTimer() {
    stopNpTimer();
    _npTimer = setInterval(updateNpTimes, 500);
    updateNpTimes();
}

function stopNpTimer() {
    if (_npTimer) clearInterval(_npTimer);
    _npTimer = null;
}

function formatAudioTime(sec) {
    if (!isFinite(sec) || sec < 0) return "0:00";
    const m = Math.floor(sec / 60);
    const s = Math.floor(sec % 60);
    return m + ":" + String(s).padStart(2, "0");
}

function updateNpTimes() {
    const cur = document.getElementById("np-current");
    const dur = document.getElementById("np-duration");
    if (!cur || !dur) return;
    if (_npSource === "youtube") {
        if (!_ytPlayer || !_ytPlayerReady) return;
        cur.textContent = formatAudioTime(_ytPlayer.getCurrentTime ? _ytPlayer.getCurrentTime() : 0);
        dur.textContent = formatAudioTime(_ytPlayer.getDuration ? _ytPlayer.getDuration() : 0);
        return;
    }
    const audio = document.getElementById(_npSource === "local" ? "local-audio" : "stream-audio");
    if (!audio) return;
    cur.textContent = formatAudioTime(audio.currentTime);
    dur.textContent = formatAudioTime(audio.duration);
}

const MUSIC_API = () => localStorage.getItem("MOMENTO_MUSIC_API") || sameOriginApiBase() || "http://127.0.0.1:8787";

function escapeHtml(str) {
    return String(str == null ? "" : str)
        .replace(/&/g, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;")
        .replace(/"/g, "&quot;")
        .replace(/'/g, "&#39;");
}

const PIPED_INSTANCES = [
    "https://pipedapi.kavin.rocks",
    "https://pipedapi.syncpundit.io",
    "https://pipedapi.adminforge.de",
    "https://api.piped.private.coffee",
    "https://pipedapi.projekt.net.in",
];

let _musicResults = [];

let _altMusicHost = null;

let _ytPlayer = null;

let _ytPlayerReady = false;

let _ytApiLoading = null;

async function pipedFetch(pathAndQuery) {
    let lastErr;
    for (const base of PIPED_INSTANCES) {
        try {
            const res = await fetch(base + pathAndQuery, { signal: AbortSignal.timeout(9000) });
            if (!res.ok) throw new Error("HTTP " + res.status);
            return await res.json();
        } catch (e) {
            lastErr = e;
        }
    }
    throw lastErr || new Error("Search temporarily unavailable");
}

function rankYoutubeItem(it) {
    const title = String(it.title || "").toLowerCase();
    const up = String(it.uploaderName || it.uploader || it.author || "").toLowerCase();
    let score = Math.log10((it.views || it.viewCount || 1) + 1);

    if (/topic|vevo|official audio|official music|records|entertainment/.test(up)) score += 8;
    if (/official audio|lyrics|audio only|topic/.test(title)) score += 5;
    if (/official video|music video/.test(title)) score += 2;

    if (/podcast|interview|full album|nightcore|8d audio|slowed|reverb/.test(title)) score -= 6;
    if (/live performance|concert|reaction/.test(title)) score -= 3;
    return score;
}

async function searchViaPiped(q) {
    const queries = [
        `/search?q=${encodeURIComponent(q + " official audio")}&filter=music_songs`,
        `/search?q=${encodeURIComponent(q)}&filter=music_songs`,
        `/search?q=${encodeURIComponent(q + " topic")}&filter=videos`,
        `/search?q=${encodeURIComponent(q)}&filter=videos`,
    ];
    let items = [];
    for (const path of queries) {
        try {
            const json = await pipedFetch(path);
            const batch = json.items || json || [];
            if (Array.isArray(batch) && batch.length) {
                items = items.concat(batch);
                if (items.length >= 15) break;
            }
        } catch (e) {  }
    }
    const seen = new Set();
    const mapped = [];
    for (const it of items) {
        const id = it.id || it.videoId ||
            (it.url || "").replace(/^.*[?&]v=/, "").replace(/&.*/, "") ||
            (it.url || "").split("/").pop();
        if (!id || seen.has(id)) continue;
        seen.add(id);
        mapped.push({
            source: "youtube",
            id: String(id),
            title: it.title || "Untitled",
            artist: (it.uploaderName || it.uploader || it.author || "YouTube").toString(),
            artwork: it.thumbnail || (it.thumbnails && it.thumbnails[0]) || null,
            plays: it.views || it.viewCount || 0,
            preview: false,
            _rank: rankYoutubeItem(it)
        });
    }
    mapped.sort((a, b) => (b._rank || 0) - (a._rank || 0));
    return mapped.slice(0, 25);
}

function ensureYTPlayer() {
    if (window.location.protocol === "file:") {
        return Promise.reject(new Error(
            "YouTube needs http:// not file://, open Momento via a local server (e.g. npx serve .) or Live Server"
        ));
    }
    if (_ytPlayer && _ytPlayerReady) return Promise.resolve(_ytPlayer);
    if (_ytApiLoading) return _ytApiLoading;

    _ytApiLoading = new Promise((resolve, reject) => {
        const startPlayer = () => {
            try {
                if (!_ytPlayer) {
                    const slot = document.getElementById("yt-player-slot");
                    if (!slot) {
                        const d = document.createElement("div");
                        d.id = "yt-player-slot";
                        d.style.cssText = "position:absolute;width:1px;height:1px;overflow:hidden;opacity:0;pointer-events:none;";
                        document.body.appendChild(d);
                    }
                    _ytPlayer = new YT.Player("yt-player-slot", {
                        height: "1",
                        width: "1",
                        playerVars: {
                            autoplay: 0,
                            controls: 0,
                            disablekb: 1,
                            fs: 0,
                            modestbranding: 1,
                            playsinline: 1,
                            rel: 0,
                            origin: window.location.origin
                        },
                        events: {
                            onReady: () => {
                                _ytPlayerReady = true;
                                resolve(_ytPlayer);
                            },
                            onStateChange: onYTPlayerStateChange,
                            onError: () => {  }
                        }
                    });
                } else {
                    resolve(_ytPlayer);
                }
            } catch (e) {
                _ytApiLoading = null;
                reject(e);
            }
        };

        if (window.YT && window.YT.Player) {
            startPlayer();
            return;
        }
        const prev = window.onYouTubeIframeAPIReady;
        window.onYouTubeIframeAPIReady = () => {
            if (typeof prev === "function") try { prev(); } catch (e) {}
            startPlayer();
        };
        if (!document.querySelector('script[src*="youtube.com/iframe_api"]')) {
            const tag = document.createElement("script");
            tag.src = "https://www.youtube.com/iframe_api";
            document.head.appendChild(tag);
        }
        setTimeout(() => {
            if (!_ytPlayerReady) {
                _ytApiLoading = null;
                reject(new Error("YouTube player failed to load"));
            }
        }, 12000);
    });
    return _ytApiLoading;
}

function onYTPlayerStateChange(e) {
    if (!window.YT) return;
    if (e.data === YT.PlayerState.ENDED) {
        if (_npLoop && _ytPlayer && _ytPlayerReady) {
            try {
                _ytPlayer.seekTo(0, true);
                _ytPlayer.playVideo();
                return;
            } catch (err) {}
        }
        _streamPlaying = false;
        _archivePlaying = false;
        updateNpPlayBtn();
    } else if (e.data === YT.PlayerState.PLAYING) {
        _streamPlaying = true;
        _archivePlaying = true;
        updateNpPlayBtn();
        applyMusicLoopState();
    } else if (e.data === YT.PlayerState.PAUSED) {
        _streamPlaying = false;
        _archivePlaying = false;
        updateNpPlayBtn();
    }
}

async function playYouTubeVideo(videoId) {
    const player = await ensureYTPlayer();
    player.setVolume(Math.round(_musicVolume * 100));

    return new Promise((resolve, reject) => {
        let settled = false;
        const finish = (ok, err) => {
            if (settled) return;
            settled = true;
            try { player.removeEventListener("onStateChange", onState); } catch (e) {}
            try { player.removeEventListener("onError", onErr); } catch (e) {}
            clearTimeout(timer);
            ok ? resolve() : reject(err || new Error("playback failed"));
        };
        const onState = (e) => {
            if (e.data === YT.PlayerState.PLAYING) finish(true);
        };
        const onErr = (e) => {

            const code = e && e.data;
            let msg = "video unavailable (private, region-locked, or removed)";
            if (code === 101 || code === 150) msg = "embedding disabled by uploader";
            else if (code === 100) msg = "video not found or private";
            else if (code === 5) msg = "HTML5 player error";
            finish(false, new Error(msg));
        };
        const timer = setTimeout(() => finish(false, new Error("timeout waiting for YouTube")), 10000);
        player.addEventListener("onStateChange", onState);
        player.addEventListener("onError", onErr);
        try {
            player.loadVideoById({ videoId: videoId, startSeconds: 0 });

            setTimeout(() => {
                try { if (player.playVideo) player.playVideo(); } catch (e) {}
            }, 400);
        } catch (e) {
            finish(false, e);
        }
    });
}

function pauseYouTubePlayer() { if (_ytPlayer && _ytPlayerReady) try { _ytPlayer.pauseVideo(); } catch(e){} }

function resumeYouTubePlayer() { if (_ytPlayer && _ytPlayerReady) try { _ytPlayer.playVideo(); } catch(e){} }

function stopYouTubePlayer() { if (_ytPlayer && _ytPlayerReady) try { _ytPlayer.stopVideo(); } catch(e){} }

function setYouTubePlayerVolume(vol0to1) { if (_ytPlayer && _ytPlayerReady) try { _ytPlayer.setVolume(Math.round(vol0to1 * 100)); } catch(e){} }

async function getAltMusicHost() {
    if (_altMusicHost) return _altMusicHost;
    try {
        const res = await fetch("https://api.audius.co");
        const json = await res.json();
        const hosts = json.data || [];
        _altMusicHost = (hosts[0] || "https://discoveryprovider.audius.co").replace(/\/$/, "");
    } catch {
        _altMusicHost = "https://discoveryprovider.audius.co";
    }
    return _altMusicHost;
}

const MUSIC_SEARCH_TIMEOUT_MS = 30000;

async function searchFreeMusic() {
    const input = document.getElementById("music-search-input");
    const status = document.getElementById("music-search-status");
    const list = document.getElementById("music-search-results");
    if (!input || !list) return;
    const q = input.value.trim();
    if (!q) {
        showToast("Type a song, artist, or genre", "warn");
        return;
    }
    if (!navigator.onLine) {
        showToast("📡 Offline, use your local library", "warn");
        return;
    }
    if (status) status.textContent = "Searching…";
    list.innerHTML = "";
    _musicResults = [];

    const searchPromise = (async () => {
        let allTracks = [];
        try {
            const res = await fetch(MUSIC_API() + "/api/search?q=" + encodeURIComponent(q), { signal: AbortSignal.timeout(12000) });
            if (res.ok) {
                const data = await res.json();
                const tracks = (data.tracks || []).map(t => ({
                    source: "youtube",
                    id: t.id,
                    title: t.title,
                    artist: t.artist || "YouTube",
                    artwork: t.artwork,
                    plays: t.views || 0,
                    preview: false
                }));
                allTracks.push(...tracks);
            }
        } catch (e) {
            console.warn("API search failed:", e);
        }

        try {
            const tracks = await searchViaPiped(q);
            allTracks.push(...tracks);
        } catch (e) {
            console.warn("Piped search failed:", e);
            if (status) status.textContent = "Searching alternative sources…";
        }

        try {
            const host = await getAltMusicHost();
            const res = await fetch(`${host}/v1/tracks/search?query=${encodeURIComponent(q)}&app_name=Momento&limit=25`);
            const json = await res.json();
            const tracks = (json.data || [])
                .filter(t => t && t.id && t.title)
                .sort((a, b) => (b.play_count || 0) - (a.play_count || 0))
                .slice(0, 20);
            allTracks.push(...tracks.map(t => ({
                source: "audius",
                id: t.id,
                title: t.title,
                artist: (t.user && (t.user.name || t.user.handle)) || "Unknown",
                artwork: t.artwork && (t.artwork["150x150"] || t.artwork["480x480"]),
                plays: t.play_count || 0,
                preview: false
            })));
        } catch (e) {
            console.warn("Alternative search failed", e);
        }
        return allTracks;
    })();

    try {
        const timeout = new Promise((resolve, reject) => setTimeout(() => reject(new Error("timeout")), MUSIC_SEARCH_TIMEOUT_MS));
        const finalTracks = await Promise.race([searchPromise, timeout]);

        if (finalTracks.length) {
            _musicResults = finalTracks;
            if (status) status.textContent = finalTracks.length + " tracks found";
            renderMusicResults(list);
        } else {
            if (status) status.textContent = "No results";
            showToast("No tracks found, try another search", "warn");
        }
    } catch (e) {
        if (e.message === "timeout") {
            if (status) status.textContent = `Search timed out! Could not find any results for ${q}`;
            showToast(`Search timed out! Could not find any results for ${q}`, "error");
        } else {
            console.error("Music search failed unexpectedly:", e);
            if (status) status.textContent = "Search failed";
            showToast("Music search failed unexpectedly", "error");
        }
    }
}

function renderMusicResults(listEl) {
    listEl.innerHTML = "";
    _musicResults.forEach((track, index) => {
        const li = document.createElement("li");
        li.className = "music-search-result-item";
        li.dataset.trackId = String(track.id);

        const details = document.createElement("div");
        details.className = "music-track-details";
        const artist = track.artist || track.uploader || "Unknown";
        details.innerHTML =
            "<strong>" + escapeHtml(track.title || "Untitled") + "</strong>" +
            "<span>" + escapeHtml(artist) + "</span>";

        const playBtn = document.createElement("button");
        playBtn.type = "button";
        playBtn.className = "btn-primary";
        playBtn.textContent = "Play";
        playBtn.addEventListener("click", (ev) => {
            ev.preventDefault();
            ev.stopPropagation();
            playTrackById(track.id);
        });

        li.appendChild(details);
        li.appendChild(playBtn);
        listEl.appendChild(li);
    });
}

async function playTrackById(trackId) {
  const trackIdStr = String(trackId);
  const index = _musicResults.findIndex(t => String(t.id) === trackIdStr);
  if (index === -1) {
    showToast("Track not found in results", "warn");
    return;
  }
  await playMusicResult(index);
}

async function playMusicResult(i, _triedIds) {
    const t = _musicResults[i];
    if (!t) return;
    const triedIds = _triedIds instanceof Set ? _triedIds : new Set();
    if (t.source === "youtube") triedIds.add(t.id);
    if (!navigator.onLine) {
        showToast("📡 Offline, can't stream", "warn");
        return;
    }
    const status = document.getElementById("music-search-status");
    if (status) status.textContent = "Loading…";

    try {
        stopLocalPlay();
        if (t.source === "youtube") {
            const audio = document.getElementById("stream-audio");
            if (audio) { audio.pause(); audio.removeAttribute("src"); }
            await playYouTubeVideo(t.id);
            applyMusicLoopState();
            _streamPlaying = true;
            _archivePlaying = true;
            _npSource = "youtube";
            showNowPlaying(t.title, t.artist || "YouTube", "youtube");
            if (status) status.textContent = "Playing · " + (t.title || "");
            document.querySelectorAll(".music-search-result-item").forEach(el => {
                el.classList.toggle("is-playing", el.dataset.trackId === String(t.id));
            });
            updateNpPlayBtn();
            return;
        }

        const host = await getAltMusicHost();
        const url = `${host}/v1/tracks/${encodeURIComponent(t.id)}/stream?app_name=Momento`;
        stopYouTubePlayer();
        const audio = document.getElementById("stream-audio");
        if (!audio) throw new Error("no audio element");
        audio.removeAttribute("crossorigin");
        await tryPlayAudioUrl(audio, url);
        _streamPlaying = true;
        _archivePlaying = true;
        _npSource = "archive";
        showNowPlaying(t.title, t.artist || "", "archive");
        if (status) status.textContent = "Playing";
        updateNpPlayBtn();
        audio.onended = () => {
            _streamPlaying = false;
            _archivePlaying = false;
            updateNpPlayBtn();
        };
    } catch (e) {
        console.warn("Play failed", e);
        if (t.source === "youtube") {
            try {
                const host = await getAltMusicHost();
                const res = await fetch(`${host}/v1/tracks/search?query=${encodeURIComponent(t.title)}&app_name=Momento&limit=3`);
                const json = await res.json();
                const alt = (json.data || []).find(x => x && x.id);
                if (alt) {
                    const altTrack = {
                        source: "audius",
                        id: alt.id,
                        title: alt.title,
                        artist: (alt.user && (alt.user.name || alt.user.handle)) || "Unknown",
                        artwork: alt.artwork && (alt.artwork["150x150"] || alt.artwork["480x480"]),
                        plays: alt.play_count || 0,
                        preview: false
                    };
                    if (status) status.textContent = "Playing alternative version";
                    await playMusicResultForTrack(altTrack, triedIds);
                    return;
                }
            } catch (e2) {
                console.warn("Alternative source failed", e2);
            }
        }
        showToast("Unable to play this track", "warn");
        if (status) status.textContent = "Unable to play";
        _streamPlaying = false;
        _archivePlaying = false;
        updateNpPlayBtn();
    }
}

async function playArchiveByIndex(i) { return playMusicResult(i); }

async function playArchiveItem() {}

async function playMusicResultForTrack(t, _triedIds) {
    if (!t) return;
    const triedIds = _triedIds instanceof Set ? _triedIds : new Set();
    if (t.source === "youtube") triedIds.add(t.id);
    if (!navigator.onLine) {
        showToast("📡 Offline, can't stream", "warn");
        return;
    }
    const status = document.getElementById("music-search-status");
    if (status) status.textContent = "Loading…";

    try {
        stopLocalPlay();
        if (t.source === "youtube") {
            const audio = document.getElementById("stream-audio");
            if (audio) { audio.pause(); audio.removeAttribute("src"); }
            await playYouTubeVideo(t.id);
            _streamPlaying = true;
            _archivePlaying = true;
            _npSource = "youtube";
            showNowPlaying(t.title, t.artist || "YouTube", "youtube");
            if (status) status.textContent = "Playing";
            updateNpPlayBtn();
            return;
        }
        const host = await getAltMusicHost();
        const url = `${host}/v1/tracks/${encodeURIComponent(t.id)}/stream?app_name=Momento`;
        stopYouTubePlayer();
        const audio = document.getElementById("stream-audio");
        if (!audio) throw new Error("no audio element");
        audio.removeAttribute("crossorigin");
        await tryPlayAudioUrl(audio, url);
        _streamPlaying = true;
        _archivePlaying = true;
        _npSource = "archive";
        showNowPlaying(t.title, t.artist || "", "archive");
        if (status) status.textContent = "Playing";
        updateNpPlayBtn();
        audio.onended = () => {
            _streamPlaying = false;
            _archivePlaying = false;
            updateNpPlayBtn();
        };
    } catch (e) {
        console.warn("Play failed", e);
        const detail = (e && e.message) ? e.message : "unknown";
        showToast("Unable to play this track", "warn");
        if (status) status.textContent = "Unable to play";
        _streamPlaying = false;
        _archivePlaying = false;
        updateNpPlayBtn();
    }
}

function toggleArchivePlay() {
    if (_npSource === "youtube") {
        if (_streamPlaying || _archivePlaying) {
            pauseYouTubePlayer();
            _streamPlaying = false;
            _archivePlaying = false;
        } else {
            resumeYouTubePlayer();
            _streamPlaying = true;
            _archivePlaying = true;
        }
        updateNpPlayBtn();
        return;
    }
    const audio = document.getElementById("stream-audio");
    if (!audio || !audio.src) return;
    if (_streamPlaying || _archivePlaying) {
        audio.pause();
        _streamPlaying = false;
        _archivePlaying = false;
    } else {
        audio.play().then(() => {
            _streamPlaying = true;
            _archivePlaying = true;
        }).catch(() => {});
    }
    updateNpPlayBtn();
}

function stopStream() {
    if (_ytPlayer && _ytPlayerReady) stopYouTubePlayer();
    const audio = document.getElementById("stream-audio");
    if (audio) { audio.pause(); audio.removeAttribute("src"); audio.load(); }
    _streamPlaying = false;
    _archivePlaying = false;
    updateNpPlayBtn();
}

function openMusicDB() {
    return new Promise((resolve, reject) => {
        const req = indexedDB.open(LOCAL_MUSIC_DB, 1);
        req.onupgradeneeded = () => {
            const db = req.result;
            if (!db.objectStoreNames.contains(LOCAL_MUSIC_STORE)) {
                db.createObjectStore(LOCAL_MUSIC_STORE, { keyPath: "id" });
            }
        };
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error);
    });
}

async function saveTrackToDB(track) {
    const db = await openMusicDB();
    return new Promise((resolve, reject) => {
        const tx = db.transaction(LOCAL_MUSIC_STORE, "readwrite");
        tx.objectStore(LOCAL_MUSIC_STORE).put(track);
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error);
    });
}

async function loadTracksFromDB() {
    try {
        const db = await openMusicDB();
        return new Promise((resolve, reject) => {
            const tx = db.transaction(LOCAL_MUSIC_STORE, "readonly");
            const req = tx.objectStore(LOCAL_MUSIC_STORE).getAll();
            req.onsuccess = () => resolve(req.result || []);
            req.onerror = () => reject(req.error);
        });
    } catch (e) {
        console.warn("IDB load fail", e);
        return [];
    }
}

async function deleteTrackFromDB(id) {
    const db = await openMusicDB();
    return new Promise((resolve, reject) => {
        const tx = db.transaction(LOCAL_MUSIC_STORE, "readwrite");
        tx.objectStore(LOCAL_MUSIC_STORE).delete(id);
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error);
    });
}

async function initLocalLibrary() {
    const rows = await loadTracksFromDB();
    _localTracks = rows.map(r => ({
        id: r.id,
        name: r.name,
        artist: r.artist || "Local file",
        blob: r.blob,
        url: r.blob ? URL.createObjectURL(r.blob) : null
    }));
    renderLocalTrackList();
}

function renderLocalTrackList() {
    const list = document.getElementById("local-track-list");
    if (!list) return;
    if (!_localTracks.length) {
        list.innerHTML = `<li class="music-track-label">No tracks yet, add some files</li>`;
        return;
    }
    list.innerHTML = _localTracks.map((t, i) => `
        <li class="local-track-item ${_localPlaying && _localIndex === i ? "playing" : ""}">
            <span class="local-track-name" title="${t.name.replace(/"/g, "")}">${t.name.replace(/[<>]/g, "")}</span>
            <div class="local-track-actions">
                <button type="button" class="btn-primary btn-sm" onclick="playLocalByIndex(${i})">${_localPlaying && _localIndex === i ? "⏸" : "▶"}</button>
                <button type="button" class="btn-danger btn-sm" onclick="removeLocalTrack(${i})" title="Remove">✕</button>
            </div>
        </li>
    `).join("");
}

async function loadLocalTracks(event) {
    const files = event.target.files;
    if (!files || !files.length) return;
    for (const f of files) {
        const id = Date.now() + "_" + Math.random().toString(36).slice(2, 8);
        const track = { id, name: f.name, artist: "Local file", blob: f };
        await saveTrackToDB(track);
        _localTracks.push({
            id,
            name: f.name,
            artist: "Local file",
            blob: f,
            url: URL.createObjectURL(f)
        });
    }
    renderLocalTrackList();
    showToast(`Added ${files.length} track(s) to library`, "info");
    event.target.value = "";
}

function playLocalByIndex(i) {
    if (i < 0 || i >= _localTracks.length) return;
    const audio = document.getElementById("local-audio");
    if (!audio) return;
    if (_localPlaying && _localIndex === i) {
        audio.pause();
        _localPlaying = false;
        updateNpPlayBtn();
        renderLocalTrackList();
        return;
    }
    stopStream();
    _localIndex = i;
    const track = _localTracks[i];
    if (!track.url && track.blob) track.url = URL.createObjectURL(track.blob);
    audio.src = track.url;
    audio.volume = _musicVolume;
    audio.play().then(() => {
        _localPlaying = true;
        _npSource = "local";
        showNowPlaying(track.name, track.artist || "Local file", "local");
        updateNpPlayBtn();
        renderLocalTrackList();
    }).catch(err => {
        console.error(err);
        showToast("Couldn't play that file", "warn");
    });
    audio.onended = () => {
        const next = nextLocalIndex();
        if (next !== null) {
            playLocalByIndex(next);
        } else {
            _localPlaying = false;
            updateNpPlayBtn();
            renderLocalTrackList();
        }
    };
}

function toggleLocalPlayByIndex(i) {
    playLocalByIndex(typeof i === "number" ? i : _localIndex);
}

function toggleLocalPlay() {
    playLocalByIndex(_localIndex);
}

async function removeLocalTrack(i) {
    const track = _localTracks[i];
    if (!track) return;
    if (_localPlaying && _localIndex === i) stopLocalPlay();
    try { if (track.url) URL.revokeObjectURL(track.url); } catch (e) {}
    await deleteTrackFromDB(track.id);
    _localTracks.splice(i, 1);
    if (_localIndex >= _localTracks.length) _localIndex = Math.max(0, _localTracks.length - 1);
    renderLocalTrackList();
}

function stopLocalPlay() {
    const audio = document.getElementById("local-audio");
    if (audio) audio.pause();
    _localPlaying = false;
    updateNpPlayBtn();
    renderLocalTrackList();
}

function nextLocalTrack(auto) {
    if (!_localTracks.length) return;
    const next = (_localIndex + 1) % _localTracks.length;
    playLocalByIndex(next);
}

function closeProgressPanel() {
    setTimeout(updateNowPlayingVisibility, 50);
    const panel = document.getElementById("progress-panel");
    if (panel) panel.classList.add("hidden");
}

function toggleTodoDrawer(force) {
    setTimeout(updateNowPlayingVisibility, 50);
    const d = document.getElementById("todo-drawer");
    if (!d) return;
    const open = force === true ? true : force === false ? false : !d.classList.contains("show");
    setAppScreenState("todo-drawer", open);
    if (open) renderTodos();
}

const APP_BACKDROP_SCREEN_IDS = [
    "crates-page", "boosters-page", "calendar-page",
    "todo-drawer", "app-settings-panel", "quests-panel"
];

function syncAppScreenBackdrop() {
    const backdrop = document.getElementById("app-screen-backdrop");
    if (!backdrop) return;
    const active = APP_BACKDROP_SCREEN_IDS.some(id => {
        const el = document.getElementById(id);
        return el && el.classList.contains("show") && !el.classList.contains("hidden");
    });
    backdrop.classList.toggle("hidden", !active);
}

function setAppScreenState(id, open) {
    const el = document.getElementById(id);
    if (!el) return;
    if (open) closeBackgroundModalsForPage(id);
    el.classList.toggle("show", !!open);
    el.classList.toggle("hidden", !open);
    el.setAttribute("aria-hidden", open ? "false" : "true");
    syncAppScreenBackdrop();
}

const APP_MODAL_OVERLAY_IDS = [
    "cal-event-modal", "cal-yearly-modal", "scratch-preset-modal",
    "preset-choice-modal", "copy-day-modal", "block-detail-modal"
];

function closeAppModalOverlays(exceptId) {
    try {
        document.querySelectorAll(".modal-overlay").forEach(el => {
            if (!el) return;
            if (exceptId && el.id === exceptId) return;
            if (APP_MODAL_OVERLAY_IDS.indexOf(el.id) === -1 && !el.id) return;
            el.classList.add("hidden");
            el.setAttribute("aria-hidden", "true");
        });
    } catch (e) {}
    return true;
}

function closeBackgroundModalsForPage(exceptId) {
    const ids = [
        "progress-panel", "weekly-review-panel", "app-customiser-panel", "widget-customiser-panel",
        "crates-page", "boosters-page", "calendar-page", "timeline-page", "music-page",
        "app-settings-panel", "todo-drawer", "quests-panel"
    ];
    ids.forEach(id => {
        if (id === exceptId) return;
        const el = document.getElementById(id);
        if (!el) return;
        el.classList.remove("show");
        el.classList.add("hidden");
        el.setAttribute("aria-hidden", "true");
    });
    closeAppModalOverlays();
    const detail = document.getElementById("quest-detail-overlay");
    if (detail) detail.classList.remove("show");
    if (exceptId !== "ai-chat" && typeof closeAiChat === "function") closeAiChat();
    syncAppScreenBackdrop();
    return true;
}

function closeAppScreensForAiChat() {
    closeBackgroundModalsForPage("ai-chat");
}

function closeActiveAppScreen() {
    const visible = APP_BACKDROP_SCREEN_IDS.find(id => {
        const el = document.getElementById(id);
        return el && el.classList.contains("show") && !el.classList.contains("hidden");
    });
    if (!visible) { syncAppScreenBackdrop(); return; }
    if (visible === "crates-page") closeCratesPage();
    else if (visible === "boosters-page") closeBoostersPage();
    else if (visible === "calendar-page") closeCalendarPage();
    else if (visible === "todo-drawer") toggleTodoDrawer(false);
    else if (visible === "app-settings-panel") toggleAppSettings(false);
    else if (visible === "quests-panel") closeQuestsPanel();
}

function openTimelinePage() {
    closeBackgroundModalsForPage("timeline-page");
    setTimeout(updateNowPlayingVisibility, 50);
    if (!isFeatureUnlocked("timeline")) {
        const info = getLevelInfo(data.xp || 0);
        const need = LEVEL_TABLE[FEATURE_UNLOCKS.timeline];
        alert(`🔒 Timeline Visualizer is locked!\nReach ${need ? need.rank : "Beginner 1"} to unlock.\n(You are ${info.rank})`);
        return;
    }
    const page = document.getElementById("timeline-page");
    if (!page) return;
    page.classList.remove("hidden");
    renderTimelinePage();
}

function closeTimelinePage() {
    const page = document.getElementById("timeline-page");
    if (page) page.classList.add("hidden");
}

function renderTimelinePage() {
    const dayLabel = document.getElementById("timeline-page-day");
    if (dayLabel) dayLabel.textContent = DAYS[data.currentDay];
    renderTimeline();
    const legend = document.getElementById("timeline-legend");
    if (legend) {
        const day = DAYS[data.currentDay];
        const tasks = data.schedules[day] || [];
        const items = [];
        tasks.forEach((t, i) => {
            if (t.isSleep) return;
            items.push(`
                <div class="tl-legend-item">
                    <span class="tl-legend-time">${t.start}-${t.end}</span>
                    <span class="tl-legend-name">${t.task || "Untitled"}${t.completed ? " ✓" : ""}</span>
                    <button type="button" class="tl-legend-del" onclick="timelineRemoveBlock(${i})" title="Remove">✕</button>
                </div>`);
        });
        legend.innerHTML = items.join("") || "<em class='todo-empty'>No blocks, click + Add</em>";
    }
}

function timelineAddBlock() {
    const day = DAYS[data.currentDay];
    if (!data.schedules[day]) data.schedules[day] = [];
    const tasks = data.schedules[day].filter(t => !t.isSleep);
    let startM = 9 * 60;
    if (tasks.length) {
        const last = tasks[tasks.length - 1];
        startM = timeToMinutes(last.end);
        if (startM >= 22 * 60) startM = 8 * 60;
    }
    const endM = Math.min(startM + 60, 23 * 60 + 45);
    data.schedules[day].push({
        start: formatMinutes(startM),
        end: formatMinutes(endM),
        task: "New block",
        completed: false
    });
    data.schedules[day].sort((a, b) => timeToMinutes(a.start) - timeToMinutes(b.start));
    saveData();
    renderTimelinePage();
    renderTasks();
}

function timelineRemoveBlock(index) {
    const day = DAYS[data.currentDay];
    const tasks = data.schedules[day] || [];
    if (index < 0 || index >= tasks.length) return;
    if (tasks[index].isSleep) return;
    const task = tasks[index];
    const dayTasksBefore = JSON.parse(JSON.stringify(tasks));
    const dataXpBefore = data.xp;
    let revoked = 0;
    if (task.completed && isXPAwardedToday(task)) {
        revoked = revokeXPForTask(task);
    }
    tasks.splice(index, 1);
    saveData();
    renderTimelinePage();
    renderTasks();
    renderWeeklyAnalytics();
    updateXPDisplay();
    undoCapture(`🗑️ Block "${task.task || "Untitled"}" deleted${revoked ? " (−"+revoked+" XP)" : ""}`, () => {
        data.schedules[day] = dayTasksBefore;
        data.xp = dataXpBefore;
        saveData();
        renderTimelinePage();
        renderTasks();
        renderWeeklyAnalytics();
        updateXPDisplay();
    });
}

const FOCUS_LENGTHS = [
    { id: "sprint", work: 17, brk: 3, label: "17 / 3", name: "Quick sprint", rewardId: "focus_plus" },
    { id: "classic", work: 25, brk: 5, label: "25 / 5", name: "Classic", rewardId: null },
    { id: "deep", work: 50, brk: 10, label: "50 / 10", name: "Deep work", rewardId: "focus_deep" }
];

let _focusLengthId = "classic";
let _focusWorkMinutes = 25;
let _focusSessionWork = null;
let _focusLengthOverride = null;
let _focusSessionBreak = null;
let _focusBlockMode = false;
function currentWorkMinutes() { return _focusSessionWork || _focusWorkMinutes; }
function currentBreakMinutes() { return _focusSessionBreak || _focusBreakMinutes; }

function blockSplit(task) {
    let total = blockLengthMinutes(task);
    if (!total) return null;
    const now = new Date();
    const nowMin = now.getHours() * 60 + now.getMinutes();
    const startMin = (() => { const p = String(task.start).split(":"); return Number(p[0]) * 60 + Number(p[1] || 0); })();
    const elapsed = ((nowMin - startMin) % 1440 + 1440) % 1440;
    if (elapsed > 0 && elapsed < total) total = Math.max(1, total - elapsed);
    const brk = Math.min(total <= 20 ? 2 : 5, Math.max(0, total - 1));
    return { work: total - brk, brk: brk };
}

function blockLengthMinutes(task) {
    if (!task || !task.start || !task.end) return null;
    const toMin = (t) => { const p = String(t).split(":"); return Number(p[0]) * 60 + Number(p[1] || 0); };
    let mins = toMin(task.end) - toMin(task.start);
    if (!Number.isFinite(mins)) return null;
    if (mins <= 0) mins += 24 * 60;
    return Math.max(1, Math.min(240, mins));
}
let _focusBreakMinutes = 5;
let _focusLengthMenu = null;
let _focusLengthAnchor = null;

function focusLengthUnlocked(len) {
    if (!len) return false;
    if (!len.rewardId) return true;
    const r = REWARD_CATALOG.find(x => x.id === len.rewardId);
    if (!r) return true;
    const info = getLevelInfo(data.xp || 0);
    return info.levelIndex >= r.atLevel;
}

function focusLengthById(id) {
    return FOCUS_LENGTHS.find(l => l.id === id) || FOCUS_LENGTHS[1];
}

function applyFocusLength(len) {
    if (!len) return;
    _focusLengthId = len.id;
    _focusWorkMinutes = len.work; _focusSessionWork = null; _focusSessionBreak = null; _focusBlockMode = false;
    _focusBreakMinutes = len.brk;
    try { if (typeof data !== "undefined") data.focusLength = len.id; } catch (e) {}
    if (!_focusIsRunning) {
        _focusSecondsLeft = len.work * 60;
        _focusIsBreak = false;
        _focusQuestTick = 0;
    }
    updateFocusTimerDisplay();
}

function setFocusLength(id) {
    const len = focusLengthById(id);
    if (!focusLengthUnlocked(len)) {
        const r = REWARD_CATALOG.find(x => x.id === len.rewardId);
        const rank = r && typeof LEVEL_TABLE !== "undefined" && LEVEL_TABLE[r.atLevel] ? LEVEL_TABLE[r.atLevel].rank : ("Level " + (r ? r.atLevel : "?"));
        if (typeof showToast === "function") showToast("🔒 " + len.name + " unlocks at " + rank, "warn");
        return;
    }
    applyFocusLength(len);
    try { saveData(); } catch (e) {}
    closeFocusLengthMenu();
    if (typeof showToast === "function") showToast("⏱ Focus length: " + len.label + " min", "info");
}

function closeFocusLengthMenu() {
    if (_focusLengthMenu && _focusLengthMenu.parentNode) {
        try { _focusLengthMenu.remove(); } catch (e) {}
    }
    _focusLengthMenu = null;
    _focusLengthAnchor = null;
    document.querySelectorAll(".focus-length-trigger").forEach(el => el.classList.remove("is-open"));
}

function focusLengthAnchorRect(anchor) {
    if (!anchor || !anchor.getBoundingClientRect) return null;
    return anchor.getBoundingClientRect();
}

function positionFocusLengthMenu() {
    const menu = _focusLengthMenu;
    const ar = focusLengthAnchorRect(_focusLengthAnchor);
    if (!menu || !ar) return;
    const mw = menu.offsetWidth || 200;
    const mh = menu.offsetHeight || 130;
    let left = ar.left + ar.width / 2 - mw / 2;
    left = Math.max(10, Math.min(left, window.innerWidth - mw - 10));
    let top = ar.bottom + 10;
    if (top + mh > window.innerHeight - 10) {
        top = Math.max(10, ar.top - mh - 10);
    }
    menu.style.left = left + "px";
    menu.style.top = top + "px";
}

function toggleMusicCard(btn) {
    const card = btn && btn.closest(".fx-card");
    if (!card) return;
    const collapsed = card.classList.toggle("is-collapsed");
    btn.setAttribute("aria-expanded", String(!collapsed));
}

function toggleFocusLengthMenu(anchor) {
    if (_focusLengthMenu) { closeFocusLengthMenu(); return; }
    const menu = document.createElement("div");
    menu.className = "focus-length-menu";
    const current = focusLengthById(_focusLengthId);
    menu.innerHTML = FOCUS_LENGTHS.map(len => {
        const unlocked = focusLengthUnlocked(len);
        const r = len.rewardId ? REWARD_CATALOG.find(x => x.id === len.rewardId) : null;
        const rank = r && typeof LEVEL_TABLE !== "undefined" && LEVEL_TABLE[r.atLevel] ? LEVEL_TABLE[r.atLevel].rank : "";
        const active = len.id === current.id;
        return '<button type="button" class="focus-length-item' + (active ? " is-active" : "") + (unlocked ? "" : " is-locked") + '"' +
            ' data-focus-len="' + len.id + '"' + (unlocked ? "" : " disabled") + '>' +
            '<span class="focus-length-time">' + (unlocked ? len.label : "🔒 " + len.label) + '</span>' +
            '<span class="focus-length-name">' + len.name + (unlocked ? "" : (rank ? " · " + rank : "")) + '</span>' +
        '</button>';
    }).join("");
    menu.addEventListener("click", (e) => {
        e.stopPropagation();
        const btn = e.target.closest("[data-focus-len]");
        if (!btn) return;
        setFocusLength(btn.getAttribute("data-focus-len"));
    });
    document.body.appendChild(menu);
    _focusLengthMenu = menu;
    _focusLengthAnchor = anchor || null;
    positionFocusLengthMenu();
    if (anchor) anchor.classList.add("is-open");
}

function bindFocusLengthTriggers() {
    ["focus-timer", "music-focus-timer"].forEach(function (id) {
        const el = document.getElementById(id);
        if (!el || el._lenBound) return;
        el._lenBound = true;
        el.classList.add("focus-length-trigger");
        el.setAttribute("title", "Click to change the focus length");
        el.setAttribute("role", "button");
        el.setAttribute("tabindex", "0");
        el.setAttribute("aria-haspopup", "true");
        el.setAttribute("aria-label", "Focus length - click to change");
        el.addEventListener("click", (e) => {
            e.stopPropagation();
            toggleFocusLengthMenu(el);
        });
        el.addEventListener("keydown", (e) => {
            if (e.key !== "Enter" && e.key !== " " && e.key !== "Spacebar") return;
            e.preventDefault();
            e.stopPropagation();
            toggleFocusLengthMenu(el);
        });
    });
}

if (typeof document !== "undefined") {
    document.addEventListener("click", (ev) => {
        if (!_focusLengthMenu) return;
        if (_focusLengthMenu.contains(ev.target)) return;
        const t = ev.target && ev.target.closest ? ev.target.closest(".focus-length-trigger") : null;
        if (t) return;
        closeFocusLengthMenu();
    });
    document.addEventListener("keydown", (ev) => {
        if (ev.key === "Escape" && _focusLengthMenu) closeFocusLengthMenu();
    });
    window.addEventListener("resize", () => { if (_focusLengthMenu) positionFocusLengthMenu(); });
    window.addEventListener("scroll", () => { if (_focusLengthMenu) positionFocusLengthMenu(); }, true);
}

function syncFocusLengthFromData() {
    try {
        const saved = data && data.focusLength;
        const len = focusLengthById(saved);
        if (len && focusLengthUnlocked(len)) {
            _focusLengthId = len.id;
            _focusWorkMinutes = len.work; _focusSessionWork = null; _focusSessionBreak = null; _focusBlockMode = false;
            _focusBreakMinutes = len.brk;
        }
    } catch (e) {}
}

let _focusTimerInterval = null;

let _focusSecondsLeft = currentWorkMinutes() * 60;

let _focusIsRunning = false;
let _focusDeadline = null;
let _focusQuestTick = 0;

let _focusIsBreak = false;

let _focusTaskRef = null;

let _focusMicroTasks = [];

function openFocusMode(task, index) {
    const forced = _focusLengthOverride;
    _focusSessionWork = forced ? forced.work : null;
    _focusSessionBreak = forced ? forced.brk : null;
    _focusBlockMode = !!forced;
    _focusLengthOverride = null;
    _focusTaskRef = { task, index, day: DAYS[data.currentDay] };
    _focusMicroTasks = [];
    _focusIsBreak = false;
    _focusSecondsLeft = currentWorkMinutes() * 60;
    _focusIsRunning = false;
    if (_focusTimerInterval) clearInterval(_focusTimerInterval);

    let modal = document.getElementById("focus-modal");
    if (!modal) {
        modal = document.createElement("div");
        modal.id = "focus-modal";
        modal.className = "modal-overlay";
        modal.innerHTML = `
            <div class="modal-box focus-box">
                <div class="modal-header">
                    <h3>🎯 Focus Mode</h3>
                    <button onclick="closeFocusMode()" class="close-btn">✕</button>
                </div>
                <div class="modal-body focus-body">
                    <div class="focus-task-name" id="focus-task-name"></div>
                    <div class="focus-timer" id="focus-timer">25:00</div>
                    <div class="focus-phase" id="focus-phase">Work Session</div>
                    <div class="focus-controls">
                        <button id="focus-start-btn" onclick="toggleFocusTimer()">▶ Start</button>
                        <button onclick="resetFocusTimer()">↺ Reset</button>
                        <button onclick="skipFocusPhase()">⏭ Skip</button>
                    </div>
                    <div class="focus-micro">
                        <div class="focus-micro-header">
                            <strong>Micro-tasks</strong>
                            <button onclick="addMicroTask()" class="btn-add-micro">+ Add</button>
                        </div>
                        <ul id="focus-micro-list"></ul>
                        <input type="text" id="focus-micro-input" placeholder="Add a tiny step..." onkeydown="if(event.key==='Enter')addMicroTask()">
                    </div>
                </div>
                <div class="modal-footer">
                    <button onclick="closeFocusMode()" class="btn-cancel">Exit Focus</button>
                    <button onclick="completeFocusTask()" class="btn-save-final">✓ Mark Task Done</button>
                </div>
            </div>
        `;
        document.body.appendChild(modal);
    }

    document.getElementById("focus-task-name").textContent = task.task || "Untitled Task";
    updateFocusTimerDisplay();
    bindFocusLengthTriggers();
    renderMicroTasks();
    modal.classList.remove("hidden");
}

function closeFocusMode() {
    const modal = document.getElementById("focus-modal");
    if (_focusIsRunning) {
        const keep = window.confirm("Focus timer is still running.\n\nOK = keep timer going in the background\nCancel = stop the timer");
        if (!keep) {
            stopFocusTimerHard();
        } else if (typeof showToast === "function") {
            showToast("Timer keeps running in the background", "info");
        }
    }
    if (modal) modal.classList.add("hidden");
}

function stopFocusTimerHard() {
    if (_focusTimerInterval) clearInterval(_focusTimerInterval);
    _focusTimerInterval = null;
    _focusIsRunning = false;
    _focusDeadline = null;
    _focusSecondsLeft = currentWorkMinutes() * 60;
    _focusIsBreak = false;
    _focusQuestTick = 0;
    updateFocusTimerDisplay();
}


const FX_RING_CIRCUMFERENCE = 2 * Math.PI * 112;

function updateFocusRing() {
    try {
        const ring = document.getElementById("fx-ring-progress");
        if (!ring) return;
        const total = (_focusIsBreak ? currentBreakMinutes() : currentWorkMinutes()) * 60;
        const secs = Math.max(0, Number(_focusSecondsLeft) || 0);
        const pct = total > 0 ? Math.max(0, Math.min(1, 1 - (secs / total))) : 0;
        ring.style.strokeDasharray = String(FX_RING_CIRCUMFERENCE);
        ring.style.strokeDashoffset = String(FX_RING_CIRCUMFERENCE * (1 - pct));
    } catch (e) {}
}

function logFocusMinute() {
    try {
        if (!data || typeof data !== "object") return;
        if (!data.focusLog || typeof data.focusLog !== "object") data.focusLog = {};
        const key = isoDate();
        data.focusLog[key] = (Number(data.focusLog[key]) || 0) + 1;
    } catch (e) {}
}

function flushFocusLog() {
    try { saveData(); } catch (e) {}
}

function focusLogLastDays(count, offsetDays = 0) {
    const out = [];
    const log = (data && data.focusLog && typeof data.focusLog === "object") ? data.focusLog : {};
    const letters = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
    const months = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
    const now = new Date();
    now.setDate(now.getDate() - offsetDays);
    for (let i = count - 1; i >= 0; i -= 1) {
        const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() - i);
        const key = d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0");
        out.push({
            key: key,
            label: letters[d.getDay()],
            dayNum: String(d.getDate()),
            full: months[d.getMonth()] + " " + d.getDate(),
            isToday: offsetDays === 0 && i === 0,
            mins: Number(log[key]) || 0
        });
    }
    return out;
}

function renderFocusStats() {
    try {
        const days = focusLogLastDays(7);
        const prevDays = focusLogLastDays(7, 7);
        const total = days.reduce((sum, d) => sum + d.mins, 0);
        const prevTotal = prevDays.reduce((sum, d) => sum + d.mins, 0);
        const max = Math.max(45, ...days.map(d => d.mins));

        const timeEl = document.getElementById("fx-stat-time");
        if (timeEl) {
            timeEl.textContent = total >= 60
                ? Math.floor(total / 60) + "h " + String(total % 60).padStart(2, "0") + "m"
                : total + "m";
        }
        const timeLabel = document.getElementById("fx-stat-time-label");
        if (timeLabel) timeLabel.textContent = "Total focused time";
        const tasksEl = document.getElementById("fx-stat-tasks");
        if (tasksEl) tasksEl.textContent = String((data && data.totalTasksCompleted) || 0);
        const streakEl = document.getElementById("fx-stat-streak");
        if (streakEl) streakEl.textContent = String((data && data.streak) || 0);

        const deltaEl = document.getElementById("fx-stat-delta");
        if (deltaEl) {
            const diff = total - prevTotal;
            const pct = prevTotal > 0 ? Math.round((diff / prevTotal) * 100) : (diff > 0 ? 100 : 0);
            const isPos = diff > 0;
            const isNeg = diff < 0;
            const remark = isPos
                ? "Good job, keep pushing! 🌱"
                : (isNeg ? "Slower this week — let's bounce back 💪" : "Steady as ever — keep it rolling 🌿");
            deltaEl.innerHTML = `
                <span class="focus-stat-delta ${isPos ? "positive" : (isNeg ? "negative" : "neutral")}" style="font-size:0.75rem;font-weight:700;margin-top:8px;display:inline-flex;align-items:center;gap:4px;padding:4px 10px;border-radius:999px;${isPos ? 'color:var(--fx-success);background:rgba(52,211,153,0.14)' : (isNeg ? 'color:var(--fx-danger);background:rgba(248,113,113,0.14)' : 'color:var(--muted-color);background:var(--fx-glass)')}">
                    ${isPos ? "📈" : (isNeg ? "📉" : "➖")} ${Math.abs(pct)}% ${isPos ? "more" : (isNeg ? "less" : "same")} than last week
                </span>
                <span class="focus-stat-remark">${remark}</span>
            `;
        }

        const chart = document.getElementById("fx-focus-chart");
        if (chart) {
            chart.innerHTML = days.map((d, i) => {
                const hasData = d.mins > 0;
                const h = hasData ? Math.round((d.mins / max) * 100) : 0;
                return '<div class="fx-chart-col' + (d.isToday ? ' is-today' : '') + '" title="' + d.full + ": " + d.mins + ' min">' +
                    '<div class="fx-chart-bar-wrap">' +
                        (hasData ? '<div class="fx-chart-bar" style="height:' + h + '%;animation-delay:' + (i * 0.06) + 's"></div>' : '') +
                    '</div>' +
                    '<div class="fx-chart-label">' + d.dayNum + '</div>' +
                    '<div class="fx-chart-sub">' + d.label + '</div></div>';
            }).join("");
        }
        const rangeChip = document.getElementById("fx-stats-range");
        if (rangeChip) {
            const first = days[0], last = days[days.length - 1];
            rangeChip.textContent = first && last ? (first.full + " – " + last.full) : "Last 7 days";
        }
    } catch (e) {}
}

function updateFocusTimerDisplay() {
    const secs = Math.max(0, Number(_focusSecondsLeft) || 0);
    const m = Math.floor(secs / 60);
    const s = secs % 60;
    const text = String(m).padStart(2, "0") + ":" + String(s).padStart(2, "0");
    const phaseText = _focusIsBreak ? "Break Time" : "Work Session";
    const startText = _focusIsRunning ? "Pause" : "Start";
    ["focus-timer", "music-focus-timer"].forEach(function (id) {
        const el = document.getElementById(id);
        if (el && el.textContent !== text) el.textContent = text;
    });
    ["focus-phase", "music-focus-phase"].forEach(function (id) {
        const el = document.getElementById(id);
        if (el) el.textContent = phaseText;
    });
    ["focus-start-btn", "music-focus-start"].forEach(function (id) {
        const el = document.getElementById(id);
        if (el) el.textContent = startText;
    });
    try {
        const phaseEl = document.getElementById("music-focus-phase-text");
        if (phaseEl) phaseEl.textContent = phaseText;
        updateFocusRing();
    } catch (e) {}
    try {
        document.querySelectorAll(".music-focus-panel .focus-timer, #focus-modal .focus-timer").forEach(function (el) {
            if (el && el.textContent !== text) el.textContent = text;
        });
    } catch (e) {}
}

function syncFocusFromDeadline() {
    if (!_focusIsRunning || !_focusDeadline) return;
    const left = Math.max(0, Math.ceil((_focusDeadline - Date.now()) / 1000));
    const prev = _focusSecondsLeft;
    _focusSecondsLeft = left;
    if (!_focusIsBreak && prev > left) {
        let elapsed = prev - left;
        _focusQuestTick = (_focusQuestTick || 0) + elapsed;
        while (_focusQuestTick >= 60) {
            _focusQuestTick -= 60;
            try { if (typeof trackQuestProgress === "function") trackQuestProgress("focus", 1); } catch (e) {}
            try { logFocusMinute(); } catch (e) {}
            try { renderFocusStats(); } catch (e) {}
            try { saveData(); } catch (e) {}
        }
    }
}

function finishBlockFocus() {
    _focusBlockMode = false;
    stopFocusTimerHard();
    try { playRewardSound("complete"); } catch (e) {}
    if (typeof showToast === "function") showToast("Block complete. Nice work!", "success");
}

function advanceFocusPhase() {
    if (_focusIsBreak && _focusBlockMode) { finishBlockFocus(); return; }
    if (_focusIsBreak) {
        _focusIsBreak = false;
        _focusSecondsLeft = currentWorkMinutes() * 60;
        _focusQuestTick = 0;
        _focusDeadline = Date.now() + _focusSecondsLeft * 1000;
        if (typeof showToast === "function") showToast("Focus time, back to work", "info");
    } else {
        try { awardFocusSessionBonus(); } catch (e) {}
        _focusIsBreak = true;
        _focusSecondsLeft = currentBreakMinutes() * 60;
        _focusQuestTick = 0;
        _focusDeadline = Date.now() + _focusSecondsLeft * 1000;
        if (typeof showToast === "function") showToast("Break time, " + currentBreakMinutes() + " minutes", "info");
    }
    try {
        if (typeof playRewardSound === "function") playRewardSound("complete");
        else if (typeof playChime === "function") playChime();
    } catch (e) {}
    updateFocusTimerDisplay();
}

function syncFocusAfterWake() {
    if (!_focusIsRunning || !_focusDeadline) return;
    const left = Math.max(0, Math.ceil((_focusDeadline - Date.now()) / 1000));
    const phaseLen = (_focusIsBreak ? 5 : 25) * 60;

    if (left <= 0) {
        const missed = Date.now() - _focusDeadline;
        if (missed > phaseLen * 1000) {
            stopFocusTimerHard();
            if (typeof showToast === "function") {
                showToast("⏱ Focus session ended while you were away", "info");
            }
            return;
        }
        if (!_focusIsBreak && _focusSecondsLeft > 0) accountFocusMinutes(_focusSecondsLeft);
        advanceFocusPhase();
        return;
    }
    const prevLeft = _focusSecondsLeft;
    _focusSecondsLeft = left;
    if (!_focusIsBreak && prevLeft > left) accountFocusMinutes(prevLeft - left);
    updateFocusTimerDisplay();
}

/* Adds focused seconds to the focus quest and the focus log, one minute at a
   time. Called from the running timer, so progress doesn't wait for a pause. */
function accountFocusMinutes(elapsedSec) {
    _focusQuestTick = (_focusQuestTick || 0) + elapsedSec;
    while (_focusQuestTick >= 60) {
        _focusQuestTick -= 60;
        try { if (typeof trackQuestProgress === "function") trackQuestProgress("focus", 1); } catch (e) {}
        try { logFocusMinute(); } catch (e) {}
        try { renderFocusStats(); } catch (e) {}
        try { saveData(); } catch (e) {}
    }
}

function ensureFocusTicker() {
    if (_focusTimerInterval) clearInterval(_focusTimerInterval);
    _focusTimerInterval = setInterval(function focusTick() {
        if (!_focusIsRunning) return;
        syncFocusAfterWake();
        if (!_focusIsRunning) return;
        if (_focusSecondsLeft <= 0) {
            advanceFocusPhase();
            return;
        }
        updateFocusTimerDisplay();
    }, 250);
}

function toggleFocusTimer() {
    if (_focusIsRunning) {
        syncFocusFromDeadline();
        if (_focusTimerInterval) clearInterval(_focusTimerInterval);
        _focusTimerInterval = null;
        _focusIsRunning = false;
        _focusDeadline = null;
        updateFocusTimerDisplay();
        return;
    }
    _focusIsRunning = true;
    if (!_focusSecondsLeft || _focusSecondsLeft < 0) _focusSecondsLeft = currentWorkMinutes() * 60;
    _focusDeadline = Date.now() + Math.max(1, _focusSecondsLeft) * 1000;
    ensureFocusTicker();
    try {
        if (!window._focusVisBound) {
            window._focusVisBound = true;
            document.addEventListener("visibilitychange", function () {
                if (!_focusIsRunning) return;
                syncFocusAfterWake();
            });
            window.addEventListener("focus", function () {
                if (!_focusIsRunning) return;
                syncFocusAfterWake();
                ensureFocusTicker();
                updateFocusTimerDisplay();
            });
        }
    } catch (e) {}
    updateFocusTimerDisplay();
}

function awardFocusSessionBonus() {
    const ref = _focusTaskRef;

    const onActive =
        ref &&
        ref.task &&
        !ref.task.isSleep &&
        !ref.task.completed &&
        typeof isTaskActive === "function" &&
        isTaskActive(ref.task) &&
        data.currentDay === getTodayIndex();

    if (!onActive) {
        showToast("Session done, link an active today block for XP", "info");
        return;
    }

    const bonus = 35;
    const label = ref.task.task || "Active block";

    const before = data.xp || 0;
    data.xp = before + bonus;
    const infoBefore = getLevelInfo(before);
    const infoAfter = getLevelInfo(data.xp);
    saveData();
    updateXPDisplay();
    playRewardSound("complete");
    if (typeof showXPPopup === "function") {
        showXPPopup(bonus, label + " (focus)", infoAfter);
    } else {
        showToast(`+${bonus} XP, ${label}`, "info");
    }
    if (infoAfter.levelIndex > infoBefore.levelIndex) {
        checkAndUnlockRewards(infoAfter.levelIndex);
        showLevelUp(infoAfter.rank);
        playRewardSound("levelup");
    }
}

function resetFocusTimer() {
    stopFocusTimerHard();
}

function skipFocusPhase() {
    const wasRunning = _focusIsRunning;
    if (_focusIsBreak && _focusBlockMode) { finishBlockFocus(); return; }
    if (_focusIsBreak) {
        _focusIsBreak = false;
        _focusSecondsLeft = currentWorkMinutes() * 60;
        showToast("Skipped to focus", "info");
    } else {
        _focusIsBreak = true;
        _focusSecondsLeft = currentBreakMinutes() * 60;
        showToast("Skipped to break", "info");
    }
    try {
        if (typeof playRewardSound === "function") playRewardSound("complete");
        else if (typeof playChime === "function") playChime();
    } catch (e) {}
    updateFocusTimerDisplay();

    if (wasRunning) {
        _focusIsRunning = false;
        toggleFocusTimer();
    }
}

function completeFocusTask() {
    if (!_focusTaskRef) return;
    const { task, day } = _focusTaskRef;
    try {
        if (!_focusIsBreak && typeof _focusQuestTick === "number" && _focusQuestTick >= 30) {
            if (typeof trackQuestProgress === "function") trackQuestProgress("focus", 1);
            _focusQuestTick = 0;
        }
    } catch (e) {}
    if (!task || task.completed) {
        closeFocusMode();
        return;
    }
    if (task.isSleep) {
        showToast("⛔ Sleep blocks don't award XP", "warn");
        closeFocusMode();
        return;
    }
    const todayIdx = typeof getTodayIndex === "function" ? getTodayIndex() : data.currentDay;
    const dayName = day || DAYS[data.currentDay];
    const dayIdx = DAYS.indexOf(dayName);
    if (dayIdx !== todayIdx) {
        showToast("⛔ You can only complete tasks on today's day!", "warn");
        return;
    }
    const nowM = new Date().getHours() * 60 + new Date().getMinutes();
    const startM = timeToMinutes(task.start);
    if (startM - nowM > 120) {
        showToast("⛔ Too early, only within 2 hours of start.", "warn");
        return;
    }

    task.completed = true;
    task.xpAwarded = false;
    task.xpAmount = 0;
    awardXPForTask(task);
    saveData();
    renderCurrentDay();
    if (typeof updateXPDisplay === "function") updateXPDisplay();
    if (typeof renderProgressTracker === "function") renderProgressTracker();
    closeFocusMode();
    
}

function addMicroTask() {
    const input = document.getElementById("focus-micro-input");
    if (!input) return;
    const text = input.value.trim();
    if (!text) return;
    _focusMicroTasks.push({ text, done: false });
    input.value = "";
    renderMicroTasks();
}

function toggleMicroTask(i) {
    if (_focusMicroTasks[i]) {
        _focusMicroTasks[i].done = !_focusMicroTasks[i].done;
        renderMicroTasks();
    }
}

function removeMicroTask(i) {
    _focusMicroTasks.splice(i, 1);
    renderMicroTasks();
}

function renderMicroTasks() {
    const list = document.getElementById("focus-micro-list");
    if (!list) return;
    list.innerHTML = _focusMicroTasks.map((m, i) => `
        <li class="micro-item ${m.done ? "done" : ""}">
            <input type="checkbox" ${m.done ? "checked" : ""} onchange="toggleMicroTask(${i})">
            <span>${m.text}</span>
            <button class="micro-remove" onclick="removeMicroTask(${i})">✕</button>
        </li>
    `).join("");
}

function stopAmbient() {  }

function setAmbient() {  }

function formatLocalYMD(d) {
    const x = new Date(d);
    const pad = (n) => String(n).padStart(2, "0");
    return x.getFullYear() + "-" + pad(x.getMonth() + 1) + "-" + pad(x.getDate());
}

function addDaysLocal(base, n) {
    const d = new Date(base.getFullYear(), base.getMonth(), base.getDate());
    d.setDate(d.getDate() + n);
    return d;
}

function nextWeekdayLocal(targetDow) {
    
    const now = new Date();
    const d = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    let add = (targetDow - d.getDay() + 7) % 7;
    if (add === 0) add = 7;
    d.setDate(d.getDate() + add);
    return d;
}

function getTodoQuickDateOptions() {
    const now = new Date();
    const dayNames = ["Sunday","Monday","Tuesday","Wednesday","Thursday","Friday","Saturday"];
    const dow = now.getDay();
    const curName = dayNames[dow];
    const opts = [
        { label: "Today", date: formatLocalYMD(now) },
        { label: "Tomorrow", date: formatLocalYMD(addDaysLocal(now, 1)) },
        { label: "Day after tomorrow", date: formatLocalYMD(addDaysLocal(now, 2)) }
    ];
    if (dow !== 1) {
        opts.push({ label: "Next Monday", date: formatLocalYMD(nextWeekdayLocal(1)) });
    }
    if (dow !== 1) {
        opts.push({ label: "Next " + curName, date: formatLocalYMD(addDaysLocal(now, 7)) });
    } else {
        opts.push({ label: "Next Monday", date: formatLocalYMD(addDaysLocal(now, 7)) });
    }
    return opts;
}

let _todoAddForOpen = false;
function toggleTodoAddForMenu() {
    const menu = document.getElementById("todo-add-for-menu");
    const btn = document.getElementById("todo-add-for-btn");
    if (!menu || !btn) return;
    _todoAddForOpen = !_todoAddForOpen;
    if (_todoAddForOpen) {
        const opts = getTodoQuickDateOptions();
        menu.innerHTML = opts.map((o) =>
            '<button type="button" role="menuitem" data-due="' + o.date + '">' + o.label + "</button>"
        ).join("");
        menu.querySelectorAll("button").forEach((b) => {
            b.onclick = () => {
                const due = b.getAttribute("data-due");
                addTodo(due);
                _todoAddForOpen = false;
                menu.classList.add("hidden");
                btn.textContent = "Add for ▾";
            };
        });
        menu.classList.remove("hidden");
        btn.textContent = "Add for ▴";
    } else {
        menu.classList.add("hidden");
        btn.textContent = "Add for ▾";
    }
}

document.addEventListener("click", (e) => {
    const wrap = document.querySelector(".todo-add-for-wrap");
    if (!wrap || ! _todoAddForOpen) return;
    if (!wrap.contains(e.target)) {
        _todoAddForOpen = false;
        const menu = document.getElementById("todo-add-for-menu");
        const btn = document.getElementById("todo-add-for-btn");
        if (menu) menu.classList.add("hidden");
        if (btn) btn.textContent = "Add for ▾";
    }
});

function addTodo(dueOverride) {
    ensureCrateData();
    const maxTodos = 5 + (Number(data.todoSlotBonus) || 0);
    const active = (data.todos || []).filter(x => !x.completed).length;
    if (active >= maxTodos) {
        showToast(`To-do limit reached (${maxTodos}). Buy extra slots in App Customiser.`, "warn");
        return;
    }

    const input = document.getElementById("todo-input");
    if (!input) return;
    const text = input.value.trim();
    if (!text) {
        showToast("Type a to-do first", "warn");
        input.focus();
        return;
    }
    const dueEl = document.getElementById("todo-due-input");
    let due = dueOverride || (dueEl && dueEl.value ? dueEl.value : null);
    if (!due) {
        showToast("Pick a due date for this to-do", "warn");
        if (dueEl) dueEl.focus();
        return;
    }
    
    if (dueEl && dueOverride) dueEl.value = due;

    data.todos = data.todos || [];
    data.todos.push({
        id: Date.now() + Math.random().toString(36).slice(2,7),
        text,
        completed: false,
        created: new Date().toISOString(),
        createdAt: Date.now(),
        dueDate: due,
        penaltyApplied: false
    });
    input.value = "";
    if (dueEl) dueEl.value = "";
    saveData();
    renderTodos();
    if (typeof showToast === "function") showToast("To-do added", "success");
}

function toggleTodo(id) {
    const t = (data.todos || []).find(x => x.id === id);
    if (!t) return;
    const was = t.completed;
    const baseXP = 80;

    if (!was) {
        const created = t.createdAt || (t.created ? Date.parse(t.created) : Date.now());
        const elapsedMin = (Date.now() - created) / 60000;
        const infoBefore = getLevelInfo(data.xp || 0);

        if (elapsedMin < 5) {
            const stepCost = infoBefore.needed || 100;
            const penalty = Math.max(25, Math.round(stepCost / 2));
            data.xp = Math.max(0, (data.xp || 0) - penalty);
            data.todos = (data.todos || []).filter(x => x.id !== id);
            const infoAfter = getLevelInfo(data.xp || 0);
            saveData();
            updateXPDisplay();
            renderTodos();
            showToast(`🚫 To-do under 5 min, deleted & −${penalty} XP (½ rank step)`, "warn");
            if (infoAfter.levelIndex < infoBefore.levelIndex) {
                showLevelDown(infoBefore.rank, infoAfter.rank);
                enforceLocksAfterXPChange();
            }
            return;
        }

        t.completed = true;

        const todayStr = new Date().toDateString();

        if (data.lastCompletedDate !== todayStr) {
            const yesterday = new Date();
            yesterday.setDate(yesterday.getDate() - 1);
            if (data.lastCompletedDate === yesterday.toDateString()) {
                data.streak = (data.streak || 0) + 1;
            } else {
                const broken = data.streak || 0;
                if (broken > 1 && data.lastCompletedDate) {
                    const penalty = Math.min(200, broken * 5);
                    data.xp = Math.max(0, (data.xp || 0) - penalty);
                    showToast(`Streak broken (${broken}d) −${penalty} XP`, "warn");
                }
                data.streak = 1;
            }
            data.lastCompletedDate = todayStr;
        }

        let xpEarned = getTodoXPValue(t.text);

        if (t.dueDate) {
            const dueStr = String(t.dueDate).slice(0, 10);
            const todayStrIso = new Date().toISOString().slice(0, 10);
            const dueUtc = Date.parse(dueStr + "T00:00:00Z");
            const todayUtc = Date.parse(todayStrIso + "T00:00:00Z");
            const daysLate = Math.round((todayUtc - dueUtc) / 86400000);
            if (daysLate === 1) {
                xpEarned = Math.round(xpEarned * 0.5);
                showToast("1 day late, half XP", "warn");
            } else if (daysLate > 1) {
                xpEarned = Math.max(10, Math.round(xpEarned * 0.25));
                showToast("Very late, 25% XP only", "warn");
            }
        }
        try { if (typeof trackQuestProgress === "function") trackQuestProgress("todos", 1); } catch (e) {}
        t.xpAwarded = xpEarned;
        data.totalTasksCompleted = (data.totalTasksCompleted || 0) + 1;
        data.xp = (data.xp || 0) + xpEarned;

        const infoAfter = getLevelInfo(data.xp || 0);
        showXPPopup(xpEarned, t.text, infoAfter);
        playRewardSound("complete");
        updateXPDisplay();
        if (infoAfter.levelIndex > infoBefore.levelIndex) {
            checkAndUnlockRewards(infoAfter.levelIndex);
            showLevelUp(infoAfter.rank);
            playRewardSound("levelup");
        }

        if (!t.keyGenerated) {
            t.keyGenerated = true;
            try { tryGrantCrateKey(0.25, "to-do"); } catch (e) {}
        }
        data.todos = (data.todos || []).filter(x => x.id !== id);
        saveData();
        renderTodos();
        
        return;
    } else {

        showToast("To-dos are removed when completed", "info");
        return;
    }
}

function todoDeleteLocked(t) {
    if (!t || !t.dueDate || t.completed) return false;
    const dueStr = String(t.dueDate).slice(0, 10);
    const todayStrIso = new Date().toISOString().slice(0, 10);
    const dueUtc = Date.parse(dueStr + "T00:00:00Z");
    const todayUtc = Date.parse(todayStrIso + "T00:00:00Z");
    const daysUntil = Math.round((dueUtc - todayUtc) / 86400000);
    return daysUntil <= 1;
}

function removeTodo(id) {
    const t = (data.todos || []).find(x => x.id === id);
    if (t && todoDeleteLocked(t)) {
        if (typeof showToast === "function") showToast("Too close to the due date to remove this to-do", "warn");
        return;
    }
    data.todos = (data.todos || []).filter(x => x.id !== id);
    saveData();
    renderTodos();
}

function renderTodoStats(todos) {
    const list = Array.isArray(todos) ? todos : (data.todos || []);
    const done = list.filter(t => t.completed).length;
    const active = list.filter(t => !t.completed).length;
    const todayIso = isoDate();
    const overdue = list.filter(t => {
        if (t.completed || !t.dueDate) return false;
        const due = String(t.dueDate).slice(0, 10);
        return due < todayIso;
    }).length;
    const set = (id, value) => {
        const el = document.getElementById(id);
        if (el) el.textContent = String(value);
    };
    set("todo-stat-total", list.length);
    set("todo-stat-active", active);
    set("todo-stat-overdue", overdue);
    set("todo-stat-done", done);
}

function renderTodos() {
    const list = document.getElementById("todo-list");
    const todos = data.todos || [];
    const incomplete = todos.filter(t => !t.completed).length;
    const todayStr = isoDate();
    const dueTodayCount = todos.filter(t => !t.completed && t.dueDate === todayStr).length;
    const badge = document.getElementById("todo-count-badge");
    if (badge) {
        badge.textContent = incomplete;
        badge.style.display = incomplete > 0 ? "inline-flex" : "none";
    }

    const todoBtn = document.querySelector('.quick-action-btn[onclick*="toggleTodoDrawer"]');
    if (todoBtn) {
        let bang = todoBtn.querySelector(".todo-btn-bang");
        if (dueTodayCount > 0) {
            if (!bang) {
                bang = document.createElement("span");
                bang.className = "todo-btn-bang";
                bang.textContent = "!";
                bang.title = "To-do due today";
                todoBtn.appendChild(bang);
            }
            const hoursLeft = 24 - new Date().getHours() - (new Date().getMinutes() / 60);
            bang.classList.toggle("todo-btn-bang-critical", hoursLeft <= 3);
        } else if (bang) {
            bang.remove();
        }
    }
    renderTodoStats(todos);
    if (!list) return;
    if (todos.length === 0) {
        list.innerHTML = `<li class="todo-empty">No lasting to-dos yet. Add one below!</li>`;
        return;
    }
    const sorted = [...todos].sort((a,b) => (a.completed === b.completed ? 0 : a.completed ? 1 : -1));
    const today = new Date(); today.setHours(0,0,0,0);
    const now = new Date();
    const hoursLeftToday = 24 - now.getHours() - (now.getMinutes() / 60);
    list.innerHTML = sorted.map(t => {
        let dueHtml = "";
        let urgentMark = "";
        let itemCls = t.completed ? "done" : "";
        if (t.dueDate && !t.completed) {
            const due = new Date(t.dueDate + "T00:00:00");
            const diff = Math.floor((due - today) / 86400000);
            let cls = "todo-due";
            let label = "Due " + t.dueDate;
            if (diff < 0) { cls += " overdue"; label = Math.abs(diff) + "d overdue"; }
            else if (diff === 0) {
                cls += " due-today";
                label = "Due today";

                if (hoursLeftToday <= 3) {
                    itemCls += " todo-urgent-critical";
                    urgentMark = `<span class="todo-bang todo-bang-critical" title="Due today, day almost over">!</span>`;
                } else {
                    itemCls += " todo-urgent";
                    urgentMark = `<span class="todo-bang" title="Due today">!</span>`;
                }
            }
            else if (diff === 1) { cls += " due-soon"; label = "Due tomorrow"; }
            dueHtml = `<span class="${cls}">${label}</span>`;
        } else if (t.dueDate && t.completed) {
            dueHtml = `<span class="todo-due">was ${t.dueDate}</span>`;
        }
        const lockDelete = todoDeleteLocked(t);
        const removeBtn = lockDelete
            ? ""
            : `<button class="todo-remove" onclick="removeTodo('${t.id}')" title="Remove">✕</button>`;
        return `
        <li class="todo-item ${itemCls.trim()}">
            ${urgentMark}
            <input type="checkbox" ${t.completed ? "checked" : ""} onchange="toggleTodo('${t.id}')">
            <span class="todo-text">${t.text}</span>
            ${dueHtml}
            ${removeBtn}
        </li>`;
    }).join("");
    try {
        if (typeof renderCalendarYear === "function") renderCalendarYear();
        if (typeof renderCalDayPanel === "function") renderCalDayPanel();
        if (typeof updateCheckin === "function") updateCheckin();
    } catch (e) {}
}

let _tlDrag = null;

function renderTimeline() {
    const container = document.getElementById("timeline-viz");
    if (!container) return;
    const day = DAYS[data.currentDay];
    container.innerHTML = "";
    container.className = "timeline-viz timeline-viz-vertical";

    const wrap = document.createElement("div");
    wrap.className = "tl-vertical-wrap";

    const gutter = document.createElement("div");
    gutter.className = "tl-gutter";
    const track = document.createElement("div");
    track.className = "tl-vtrack";

    const PX_PER_MIN = 64 / 60; 

    for (let h = 0; h < 24; h++) {
        const hourLbl = document.createElement("div");
        hourLbl.className = "tl-vhour";
        hourLbl.style.top = (h * 64) + "px";
        hourLbl.textContent = String(h).padStart(2, "0") + ":00";
        gutter.appendChild(hourLbl);

        const line = document.createElement("div");
        line.className = "tl-hline";
        line.style.top = (h * 64) + "px";
        track.appendChild(line);
    }
    track.style.height = (24 * 64) + "px";
    gutter.style.height = (24 * 64) + "px";

    if (data.currentDay === getTodayIndex()) {
        const now = new Date();
        const mins = now.getHours() * 60 + now.getMinutes();
        const nowLine = document.createElement("div");
        nowLine.className = "tl-vnow";
        nowLine.style.top = (mins * PX_PER_MIN) + "px";
        track.appendChild(nowLine);
    }

    const dayTasks = data.schedules[day] || [];

    const laneItems = [];
    dayTasks.forEach((task, realIdx) => {
        if (task.isSleep) return;
        const s = timeToMinutes(task.start);
        const e = timeToMinutes(task.end);
        let dur = e > s ? e - s : (e + 1440 - s);
        if (dur <= 0) return;
        laneItems.push({ task, realIdx, s, e: s + dur, dur });
    });
    laneItems.sort((a, b) => (a.s - b.s) || (a.e - b.e));

    const GAP_MIN = 3;
    let cursor = -1;
    let lowest = 24 * 60;
    laneItems.forEach(item => {
        const top = Math.max(item.s, cursor);
        item.top = top;
        item.height = item.dur;
        cursor = top + item.dur + GAP_MIN;
        lowest = Math.max(lowest, cursor);
    });
    const trackHeight = Math.max(24 * 64, Math.ceil((lowest + 10) * PX_PER_MIN));
    track.style.height = trackHeight + "px";
    gutter.style.height = trackHeight + "px";

    laneItems.forEach(item => {
        const task = item.task;
        const realIdx = item.realIdx;
        const s = item.s;

        const block = document.createElement("div");
        block.className = "tl-vblock" + (task.completed ? " tl-done" : "") + (isTaskActive(task) ? " tl-active" : "");
        block.style.top = (item.top * PX_PER_MIN) + "px";
        block.style.height = Math.max(item.height * PX_PER_MIN, 26) + "px";
        block.style.left = "8px";
        block.style.right = "8px";
        block.title = `${task.start} - ${task.end}: ${task.task || "Untitled"} (click for details)`;
        const safeName = String(task.task || "Untitled").replace(/</g, "<").replace(/>/g, ">");
        block.innerHTML = `
            <div class="tl-vhandle tl-vhandle-top" data-mode="resize-start"></div>
            <div class="tl-vlabel">
                <strong>${task.start} - ${task.end}</strong>
                <span class="tl-vname">${safeName}</span>
            </div>
            <div class="tl-vhandle tl-vhandle-bot" data-mode="resize-end"></div>
        `;

        let dragStart = null;
        let dragMoved = false;
        block.addEventListener("mousedown", e => {
            if (e.button !== 0) return;
            dragStart = { x: e.clientX, y: e.clientY };
            dragMoved = false;
            e.preventDefault();
            const mode = e.target.dataset.mode || "move";
            const endMin = timeToMinutes(task.end);
            const resolvedEnd = endMin > s ? endMin : endMin + 1440;
            _tlDrag = {
                index: realIdx,
                mode,
                startY: e.clientY,
                origStart: s,
                origEnd: resolvedEnd,
                trackRect: track.getBoundingClientRect(),
                pxPerMin: PX_PER_MIN
            };
            block.classList.add("tl-dragging");
            document.addEventListener("mousemove", onTimelineDrag);
            document.addEventListener("mouseup", onTimelineDrop);
        });

        block.addEventListener("click", (e) => {
            if (e.target && e.target.dataset && e.target.dataset.mode) return;
            if (dragMoved) return;
            const current = (data.schedules[DAYS[data.currentDay]] || [])[realIdx];
            if (!current || current.isSleep) return;
            if (typeof openBlockDetail === "function") openBlockDetail(current, realIdx);
        });

        block.addEventListener("mousemove", (e) => {
            if (!dragStart) return;
            if (Math.abs(e.clientY - dragStart.y) > 4 || Math.abs(e.clientX - dragStart.x) > 4) dragMoved = true;
        });

        track.appendChild(block);
    });

    wrap.appendChild(gutter);
    wrap.appendChild(track);
    container.appendChild(wrap);
}

function onTimelineDrag(e) {
    if (!_tlDrag) return;
    const { index, mode, startY, origStart, origEnd, trackRect, pxPerMin } = _tlDrag;
    const day = DAYS[data.currentDay];
    const tasks = data.schedules[day] || [];
    const task = tasks[index];
    if (!task || task.isSleep) return;

    const dy = e.clientY - startY;
    const minsDelta = Math.round((dy / pxPerMin) / 15) * 15;

    let newStart = origStart;
    let newEnd = origEnd;

    if (mode === "move") {
        newStart = Math.max(0, Math.min(1440 - 15, origStart + minsDelta));
        const dur = origEnd - origStart;
        newEnd = newStart + dur;
        if (newEnd > 1440) { newEnd = 1440; newStart = newEnd - dur; }
    } else if (mode === "resize-start") {
        newStart = Math.max(0, Math.min(origEnd - 15, origStart + minsDelta));
    } else if (mode === "resize-end") {
        newEnd = Math.max(origStart + 15, Math.min(1440, origEnd + minsDelta));
    }

    task.start = formatMinutes(newStart % 1440);
    task.end = formatMinutes(newEnd % 1440);
    renderTimeline();
}

function onTimelineDrop() {
    if (!_tlDrag) return;
    document.removeEventListener("mousemove", onTimelineDrag);
    document.removeEventListener("mouseup", onTimelineDrop);
    _tlDrag = null;
    saveData();
    renderTasks();
    renderWeeklyAnalytics();
    updateNextTask();
    updateActiveTask();
}

function formatMinutes(m) {
    m = ((m % 1440) + 1440) % 1440;
    return String(Math.floor(m / 60)).padStart(2,"0") + ":" + String(m % 60).padStart(2,"0");
}

const ANALYSER_INTENTS = {
    relax: {
        label: "Relax / Holiday",
        prompt: "relaxing chill holiday vacation rest recovery free time leisure easy slow calm peaceful weekend fun enjoy hobbies",
        checks: {
            minSleepHours: 8,
            wantedCats: ["🎮 Gaming/Relax"],
            unwantedCats: ["📚 Study/Work"],
            maxWorkPct: 15,
            minRelaxPct: 35,
            label: "relax/holiday"
        }
    },
    work: {
        label: "Full Work Flow",
        prompt: "work deep work focus blocks productivity meetings deadlines coding dev project sprint professional hustle grind career",
        checks: {
            minSleepHours: 7,
            wantedCats: ["📚 Study/Work"],
            unwantedCats: [],
            minWorkPct: 35,
            label: "work"
        }
    },
    study: {
        label: "School / Study",
        prompt: "study school revision homework exam lecture notes flashcard assignment quiz mock past paper syllabus subject tutor",
        checks: {
            minSleepHours: 8,
            wantedCats: ["📚 Study/Work"],
            unwantedCats: [],
            minWorkPct: 30,
            label: "study school exam revision"
        }
    },
    gaming: {
        label: "Gaming Week",
        prompt: "gaming game games free time relax chill fun minecraft youtube netflix movie music leisure hobby",
        checks: {
            minSleepHours: 7,
            wantedCats: ["🎮 Gaming/Relax"],
            unwantedCats: [],
            minRelaxPct: 30,
            label: "gaming relax free time chill"
        }
    },
    fitness: {
        label: "Workout Week",
        prompt: "gym workout fitness cardio weights run running training exercise hiit crossfit cycling swim yoga pilates gains muscle athletic",
        checks: {
            minSleepHours: 8,
            wantedCats: ["🏃 Exercise"],
            unwantedCats: [],
            minExercisePct: 15,
            label: "fitness workout gym exercise training"
        }
    }
};

let _analyserIntent = null;

function openAnalyser() {
    if (!isFeatureUnlocked("analyser")) {
        const info = getLevelInfo(data.xp || 0);
        const need = LEVEL_TABLE[FEATURE_UNLOCKS.analyser];
        alert(`🔒 Week Analyser is locked!\nReach ${need ? need.rank : "Beginner 3"} to unlock.\n(You are ${info.rank})`);
        return;
    }
    _analyserIntent = null;
    document.querySelectorAll(".intent-pill").forEach(p => p.classList.remove("selected"));
    document.getElementById("analyser-results").innerHTML = "";
    document.getElementById("analyser-footer").style.display = "none";
    document.getElementById("analyser-modal").classList.remove("hidden");
}

function closeAnalyser() {
    document.getElementById("analyser-modal").classList.add("hidden");
}

function selectIntent(el) {
    document.querySelectorAll(".intent-pill").forEach(p => p.classList.remove("selected"));
    el.classList.add("selected");
    _analyserIntent = el.dataset.intent;
}

function runAnalysis() {
    if (!_analyserIntent) {
        alert("Pick a week type first.");
        return;
    }

    const cfg = ANALYSER_INTENTS[_analyserIntent].checks;
    const container = document.getElementById("analyser-results");
    let totalIssues = 0;
    let html = "<div class='analyser-results-grid'>";

    DAYS.forEach((day, dayIdx) => {
        const allTasks = (data.schedules[day] || []).filter(t => t.task);
        if (allTasks.length === 0) return;
        
        const tasks = allTasks.filter(t => !t.isSleep && !/sleep|zzz|^bed$/i.test(t.task));

        
        const sleepTasks = allTasks.filter(t => t.isSleep || /sleep|zzz|bed/i.test(t.task));
        let sleepHours = 0;
        sleepTasks.forEach((sleepTask) => {
            const s = timeToMinutes(sleepTask.start);
            const e = timeToMinutes(sleepTask.end);
            sleepHours += e <= s ? (e + 1440 - s) / 60 : (e - s) / 60;
        });
        
        if (sleepHours < 0.5 && allTasks.length) {
            const sorted = allTasks.slice().sort((a, b) => timeToMinutes(a.start) - timeToMinutes(b.start));
            const last = sorted[sorted.length - 1];
            const nextDay = DAYS[(dayIdx + 1) % 7];
            const nextTasks = (data.schedules[nextDay] || []).filter(t => t.task).slice()
                .sort((a, b) => timeToMinutes(a.start) - timeToMinutes(b.start));
            if (last && nextTasks.length) {
                const endM = timeToMinutes(last.end);
                const startM = timeToMinutes(nextTasks[0].start);
                
                let gap = (startM + 1440 - endM);
                if (gap > 24 * 60) gap = gap % (24 * 60);
                
                if (gap >= 4 * 60 && gap <= 14 * 60) {
                    sleepHours = gap / 60;
                }
            } else if (last) {
                
                const endM = timeToMinutes(last.end);
                if (endM >= 20 * 60) {
                    sleepHours = (6 * 60 + 1440 - endM) / 60;
                    if (sleepHours > 14) sleepHours = 8;
                }
            }
        }
        const sleepOk = sleepHours >= cfg.minSleepHours;
        const sleepWarn = sleepHours > 0 && sleepHours < cfg.minSleepHours;

        const dayMins = {};
        let totalMins = 0;
        tasks.forEach(t => {
            const s = timeToMinutes(t.start), e = timeToMinutes(t.end);
            const dur = e > s ? (e - s) : (e + 1440 - s);
            if (dur > 0 && dur < 20 * 60) {
                const cat = detectCategory(t.task);
                dayMins[cat] = (dayMins[cat] || 0) + dur;
                totalMins += dur;
            }
        });

        const pct = cat => totalMins > 0 ? Math.round(((dayMins[cat] || 0) / totalMins) * 100) : 0;

        const checks = [];

        if (sleepHours === 0) {
            checks.push({ icon: "icon-warn", sym: "⚠️", text: "No sleep block detected" });
            totalIssues++;
        } else if (!sleepOk) {
            checks.push({ icon: "icon-warn", sym: "⚠️", text: `Sleep: ${sleepHours.toFixed(1)}h (need ${cfg.minSleepHours}h+)` });
            totalIssues++;
        } else {
            checks.push({ icon: "icon-ok", sym: "✅", text: `Sleep: ${sleepHours.toFixed(1)}h ✓` });
        }

        if (cfg.minWorkPct) {
            const wp = pct("📚 Study/Work");
            if (wp < cfg.minWorkPct) {
                checks.push({ icon: "icon-bad", sym: "❌", text: `Study/Work: ${wp}% (need ${cfg.minWorkPct}%+)` });
                totalIssues++;
            } else {
                checks.push({ icon: "icon-ok", sym: "✅", text: `Study/Work: ${wp}% ✓` });
            }
        }

        if (cfg.minRelaxPct) {
            const rp = pct("🎮 Gaming/Relax");
            if (rp < cfg.minRelaxPct) {
                checks.push({ icon: "icon-bad", sym: "❌", text: `Relax/Gaming: ${rp}% (need ${cfg.minRelaxPct}%+)` });
                totalIssues++;
            } else {
                checks.push({ icon: "icon-ok", sym: "✅", text: `Relax/Gaming: ${rp}% ✓` });
            }
        }

        if (cfg.minExercisePct) {
            const ep = pct("🏃 Exercise");
            if (ep < cfg.minExercisePct) {
                checks.push({ icon: "icon-bad", sym: "❌", text: `Exercise: ${ep}% (need ${cfg.minExercisePct}%+)` });
                totalIssues++;
            } else {
                checks.push({ icon: "icon-ok", sym: "✅", text: `Exercise: ${ep}% ✓` });
            }
        }

        if (cfg.maxWorkPct !== undefined) {
            const wp = pct("📚 Study/Work");
            if (wp > cfg.maxWorkPct) {
                checks.push({ icon: "icon-bad", sym: "❌", text: `Too much work: ${wp}% (max ${cfg.maxWorkPct}% for a ${cfg.label} week)` });
                totalIssues++;
            }
        }

        html += `<div class="analyser-day-card">
            <div class="analyser-day-title">${day}</div>
            ${checks.map(c => `<div class="analyser-check"><span class="${c.icon}">${c.sym}</span><span>${c.text}</span></div>`).join("")}
        </div>`;
    });

    html += "</div>";

    const summaryColor = totalIssues === 0 ? "#20bf6b" : totalIssues <= 3 ? "#fdcb6e" : "#ff4757";
    const summaryText = totalIssues === 0
        ? `✅ Your schedule perfectly matches a <strong>${ANALYSER_INTENTS[_analyserIntent].label}</strong> week!`
        : `Found <strong>${totalIssues} issue(s)</strong>, your schedule doesn't fully match a <strong>${ANALYSER_INTENTS[_analyserIntent].label}</strong> week. Hit "Regenerate" to fix it.`;

    container.innerHTML = `<div class="analyser-summary" style="border-color:${summaryColor}; color:${summaryColor}">${summaryText}</div>` + html;
    document.getElementById("analyser-footer").style.display = totalIssues > 0 ? "flex" : "none";
}

let _calYear = new Date().getFullYear();
let _calMonth = new Date().getMonth();
let _calSelected = null;
let _calEditId = null;

function openCalendarPage() {
    const page = document.getElementById("calendar-page");
    if (!page) return;
    setAppScreenState("calendar-page", true);
    const now = new Date();
    _calYear = now.getFullYear();
    _calMonth = now.getMonth();
    if (!_calSelected) {
        _calSelected = isoDate(now);
    } else {

        const parts = _calSelected.split("-").map(Number);
        if (parts.length === 3) {
            _calYear = parts[0];
            _calMonth = parts[1] - 1;
        }
    }
    renderCalendarYear();
    renderCalDayPanel();
}

function closeCalendarPage() {
    const page = document.getElementById("calendar-page");
    if (!page) return;
    closeAppModalOverlays();
    setAppScreenState("calendar-page", false);
    const now = new Date();
    _calYear = now.getFullYear();
    _calMonth = now.getMonth();
    _calSelected = isoDate(now);
}

function calChangeMonth(delta) {
    _calMonth += delta;
    while (_calMonth < 0) { _calMonth += 12; _calYear -= 1; }
    while (_calMonth > 11) { _calMonth -= 12; _calYear++; }
    renderCalendarYear();
}

function calGoToday() {
    const now = new Date();
    _calYear = now.getFullYear();
    _calMonth = now.getMonth();
    _calSelected = isoDate(now);
    renderCalendarYear();
    renderCalDayPanel();
}

function calChangeYear(delta) {

    _calYear += delta;
    renderCalendarYear();
}

function calEventMatchesDay(ev, isoDate) {
    if (!ev || !isoDate) return false;
    if (ev.date === isoDate) return true;
    if (ev.yearly && ev.date && ev.date.length >= 10) {

        return ev.date.slice(5, 10) === isoDate.slice(5, 10);
    }
    return false;
}

function renderCalendarYear() {
    const monthNames = ["January","February","March","April","May","June","July","August","September","October","November","December"];
    const label = document.getElementById("cal-year-label");
    if (label) label.textContent = `${monthNames[_calMonth]} ${_calYear}`;
    const grid = document.getElementById("cal-year-grid");
    if (!grid) return;
    data.calendarEvents = data.calendarEvents || [];
    const eventDays = new Set();
    (data.calendarEvents || []).forEach(e => {
        if (!e.date) return;
        if (e.yearly) {

            const md = e.date.slice(5, 10);
            eventDays.add(`${_calYear}-${md}`);
        } else {
            eventDays.add(e.date);
        }
    });
    const todoDays = new Set();
    (data.todos || []).forEach(t => {
        if (t && !t.completed && t.dueDate) todoDays.add(t.dueDate);
    });
    const todayStr = isoDate();

    const first = new Date(_calYear, _calMonth, 1);
    const startPad = first.getDay();
    const daysInMonth = new Date(_calYear, _calMonth + 1, 0).getDate();

    let html = `<div class="cal-month">`;
    html += `<div class="cal-weekdays">${["S","M","T","W","T","F","S"].map(d=>`<span>${d}</span>`).join("")}</div>`;
    html += `<div class="cal-days">`;
    for (let i = 0; i < startPad; i++) html += `<button type="button" class="cal-day other-month" tabindex="-1"></button>`;
    for (let d = 1; d <= daysInMonth; d++) {
        const iso = `${_calYear}-${String(_calMonth+1).padStart(2,"0")}-${String(d).padStart(2,"0")}`;
        let cls = "cal-day";
        if (iso === todayStr) cls += " today";
        if (iso === _calSelected) cls += " selected";
        if (eventDays.has(iso)) cls += " has-events";
        if (todoDays.has(iso)) cls += " has-todo";
        const dot = todoDays.has(iso) ? `<span class="cal-todo-dot" title="To-do due"></span>` : "";
        html += `<button type="button" class="${cls}" onclick="calSelectDay('${iso}')">${d}${dot}</button>`;
    }
    html += `</div></div>`;
    grid.innerHTML = html;
}

function calSelectDay(iso) {
    _calSelected = iso;
    renderCalendarYear();
    renderCalDayPanel();
}

function renderCalDayPanel() {
    const label = document.getElementById("cal-selected-label");
    const tl = document.getElementById("cal-day-timeline");
    if (!label || !tl) return;
    if (!_calSelected) {
        label.textContent = "Select a day";
        tl.innerHTML = `<div class="cal-gantt-empty">Select a day on the calendar</div>`;
        return;
    }
    const d = new Date(_calSelected + "T12:00:00");
    label.textContent = d.toLocaleDateString(undefined, { weekday: "long", year: "numeric", month: "long", day: "numeric" });
    const events = (data.calendarEvents || []).filter(e => calEventMatchesDay(e, _calSelected))
        .sort((a,b) => (a.start || "").localeCompare(b.start || ""));

    const START_H = 0, END_H = 24;
    const hours = [];
    for (let h = START_H; h < END_H; h++) hours.push(h);
    const rangeM = (END_H - START_H) * 60;

    const yearlyEv = events.filter(e => e.yearly || e.allDay || (!e.start && !e.end));
    const timedEv = events.filter(e => !(e.yearly || e.allDay) && e.start && e.end);
    const dueTodos = (data.todos || []).filter(t => t && !t.completed && t.dueDate === _calSelected);
    const todayIso = isoDate();

    let html = "";
    if (dueTodos.length) {
        html += `<div class="cal-yearly-list cal-todo-due-list">`;
        dueTodos.forEach(t => {
            const safe = String(t.text || "To-do").replace(/</g, "&lt;");
            const dueLabel = _calSelected === todayIso ? " is due today" : " is due";
            html += `<div class="cal-yearly-chip cal-todo-due-chip"><span>📋 ${safe}${dueLabel}</span></div>`;
        });
        html += `</div>`;
    }

    if (!events.length && !dueTodos.length) {
        tl.innerHTML = `<div class="cal-gantt-empty">No events this day, + Add Event or 🔁 Yearly</div>`;
        return;
    }

    if (yearlyEv.length) {
        html += `<div class="cal-yearly-list">`;
        yearlyEv.forEach(ev => {
            const safeTitle = String(ev.title || "Yearly").replace(/</g, "&lt;");
            html += `<div class="cal-yearly-chip" onclick="calOpenEditYearly('${ev.id}')">
                <span>🔁 ${safeTitle}</span>
                <span class="cal-yearly-actions">
                    <button type="button" onclick="event.stopPropagation();calOpenEditYearly('${ev.id}')">Edit</button>
                    <button type="button" onclick="event.stopPropagation();calRemoveEvent('${ev.id}')">✕</button>
                </span>
            </div>`;
        });
        html += `</div>`;
    }

    if (!timedEv.length) {
        if (!yearlyEv.length && !dueTodos.length) {
            tl.innerHTML = `<div class="cal-gantt-empty">No timed events, + Add Event</div>`;
        } else {
            tl.innerHTML = html;
        }
        return;
    }

    html += `<div class="cal-gantt-inner">`;
    html += `<div class="cal-gantt-hours"><span>Timeline</span>`;
    hours.forEach(h => { html += `<span><b>${String(h).padStart(2,"0")}</b></span>`; });
    html += `</div>`;
    let ganttLines = "";
    for (let h = 0; h <= hours.length; h++) {
        ganttLines += `<i class="cal-gantt-line" style="left:${((h / hours.length) * 100).toFixed(4)}%"></i>`;
    }
    timedEv.forEach(ev => {
        const sParts = (ev.start || "09:00").split(":").map(Number);
        const eParts = (ev.end || "10:00").split(":").map(Number);
        let sM = sParts[0]*60 + (sParts[1]||0) - START_H*60;
        let eM = eParts[0]*60 + (eParts[1]||0) - START_H*60;
        if (eM <= sM) eM += 1440;
        sM = Math.max(0, Math.min(rangeM, sM));
        eM = Math.max(sM + 5, Math.min(rangeM, eM));
        const leftPct = (sM / rangeM) * 100;
        const widthPct = Math.max(1.1, ((eM - sM) / rangeM) * 100);
        const safeTitle = String(ev.title || "Event").replace(/</g, "&lt;").replace(/"/g, "&quot;");
        html += `<div class="cal-gantt-row cal-gantt-clickable" onclick="calOpenEditEvent('${ev.id}')">
            <div class="cal-gantt-label" title="${safeTitle}">
                <strong>${safeTitle}${ev.yearly ? " 🔁" : ""}</strong>
                <small>${ev.start || "?"} - ${ev.end || "?"}</small>
                <div class="row-actions">
                    <button type="button" onclick="event.stopPropagation();calOpenEditEvent('${ev.id}')">Reschedule</button>
                    <button type="button" class="danger" onclick="event.stopPropagation();calRemoveEvent('${ev.id}')">Remove</button>
                </div>
            </div>
            <div class="cal-gantt-track">
                ${ganttLines}
                <div class="cal-gantt-bar" style="left:${leftPct}%;width:${widthPct}%;" title="${safeTitle}: ${ev.start}-${ev.end}"></div>
            </div>
        </div>`;
    });
    html += `</div>`;
    tl.innerHTML = html;
}

function calOpenAddEvent() {
    _calEditId = null;
    document.getElementById("cal-event-modal-title").textContent = "Add Event";
    document.getElementById("cal-event-title").value = "";
    document.getElementById("cal-event-date").value = _calSelected || isoDate();
    document.getElementById("cal-event-start").value = "09:00";
    document.getElementById("cal-event-end").value = "10:00";
    document.getElementById("cal-event-notes").value = "";
    document.getElementById("cal-event-modal").classList.remove("hidden");
    if (typeof attachSmartTimeInput === "function") {
        attachSmartTimeInput(document.getElementById("cal-event-start"));
        attachSmartTimeInput(document.getElementById("cal-event-end"));
    }
}

function calOpenEditEvent(id) {
    const ev = (data.calendarEvents || []).find(e => e.id === id);
    if (!ev) return;
    _calEditId = id;
    document.getElementById("cal-event-modal-title").textContent = "Edit Event";
    document.getElementById("cal-event-title").value = ev.title || "";
    document.getElementById("cal-event-date").value = ev.date || "";
    document.getElementById("cal-event-start").value = ev.start || "09:00";
    document.getElementById("cal-event-end").value = ev.end || "10:00";
    document.getElementById("cal-event-notes").value = ev.notes || "";
    document.getElementById("cal-event-modal").classList.remove("hidden");
    if (typeof attachSmartTimeInput === "function") {
        attachSmartTimeInput(document.getElementById("cal-event-start"));
        attachSmartTimeInput(document.getElementById("cal-event-end"));
    }
}

function closeCalEventModal() {
    document.getElementById("cal-event-modal").classList.add("hidden");
    _calEditId = null;
}

function calSaveEvent() {
    const title = (document.getElementById("cal-event-title").value || "").trim();
    const date = document.getElementById("cal-event-date").value;
    let start = document.getElementById("cal-event-start").value;
    let end = document.getElementById("cal-event-end").value;
    const notes = (document.getElementById("cal-event-notes").value || "").trim();
    if (!title || !date) {
        showToast("Title and date are required", "warn");
        return;
    }
    start = (typeof parseTime === "function" ? parseTime(start) : start) || null;
    end = (typeof parseTime === "function" ? parseTime(end) : end) || null;
    if (!start || !end) {
        showToast("Enter valid times as HH:MM (e.g. 09:30)", "warn");
        return;
    }
    if (timeToMinutes(end) <= timeToMinutes(start)) {
        showToast("End time must be after start time", "warn");
        return;
    }
    document.getElementById("cal-event-start").value = start;
    document.getElementById("cal-event-end").value = end;

    const yearly = !!(document.getElementById("cal-event-yearly") && document.getElementById("cal-event-yearly").checked);
    data.calendarEvents = data.calendarEvents || [];
    if (_calEditId) {
        const ev = data.calendarEvents.find(e => e.id === _calEditId);
        if (ev) {
            ev.title = title; ev.date = date; ev.start = start; ev.end = end; ev.notes = notes; ev.yearly = yearly;
        }
    } else {
        data.calendarEvents.push({
            id: Date.now() + Math.random().toString(36).slice(2,7),
            title, date, start, end, notes, yearly
        });
    }
    _calSelected = date;
    saveData();
    closeCalEventModal();
    renderCalendarYear();
    renderCalDayPanel();
    showToast("📅 Event saved", "info");
}

function calRemoveEvent(id) {
    data.calendarEvents = (data.calendarEvents || []).filter(e => e.id !== id);
    saveData();
    renderCalendarYear();
    renderCalDayPanel();
    showToast("Event removed", "info");
}

function checkOverdueTodosOnLogin() {
    data.todos = data.todos || [];
    const today = new Date(); today.setHours(0,0,0,0);
    const info = getLevelInfo(data.xp || 0);
    const stepCost = info.needed || info.stepCost || 100;
    const penalized = [];
    let totalLoss = 0;
    const removeIds = [];

    data.todos.forEach(t => {
        if (t.completed || !t.dueDate || t.penaltyApplied) return;
        const due = new Date(t.dueDate + "T00:00:00");
        const daysLate = Math.floor((today - due) / 86400000);
        if (daysLate <= 1) return;
        const extra = daysLate - 1;
        const penalty = Math.min(
            Math.round(stepCost * 0.35),
            Math.max(15, Math.round(stepCost * 0.08 * extra))
        );
        t.penaltyApplied = true;
        t.penaltyAmount = penalty;
        t.penaltyDaysLate = daysLate;
        data.xp = Math.max(0, (data.xp || 0) - penalty);
        totalLoss += penalty;
        penalized.push({ id: t.id, text: t.text, daysLate, penalty });
        if (t.id) removeIds.push(t.id);
    });

    if (!penalized.length) return;

    data.todos = data.todos.filter(t => !removeIds.includes(t.id));
    saveData();
    updateXPDisplay();
    try { if (typeof renderTodos === "function") renderTodos(); } catch (e) {}
    try { enforceLocksAfterXPChange(); } catch (e) {}

    const body = document.getElementById("overdue-penalty-body");
    const modal = document.getElementById("overdue-penalty-modal");
    if (body && modal) {
        body.innerHTML = `<p>You failed to complete ${penalized.length} to-do(s) on time.</p>
            <p><strong>−${totalLoss} XP</strong> removed as a scaled penalty (grows with your rank).</p>
            <div class="penalty-list">
                ${penalized.map(p => `<div class="penalty-item"><strong>${String(p.text||"").replace(/</g,"&lt;")}</strong><br>${p.daysLate} days late · −${p.penalty} XP</div>`).join("")}
            </div>
            <p style="margin-top:10px;font-size:0.85rem;color:var(--muted-color)">Those to-dos were removed. Stay on schedule!</p>`;
        modal.classList.remove("hidden");
    } else {
        showToast(`⚠️ ${penalized.length} overdue to-do(s) removed, −${totalLoss} XP`, "warn");
    }
}

function closeOverdueModal() {
    const modal = document.getElementById("overdue-penalty-modal");
    if (modal) modal.classList.add("hidden");

    try { if (typeof renderTodos === "function") renderTodos(); } catch (e) {}
    try { saveData(); } catch (e) {}
}
window.closeOverdueModal = closeOverdueModal;

function openAppCustomiser() {
    if (typeof isOldManMode === "function" && isOldManMode()) { if (typeof showToast === "function") showToast("Hidden in Old man mode", "info"); return; }
    try { renderClockThemePicker(); } catch (e) {}

    const panel = document.getElementById("app-customiser-panel");
    if (!panel) return;
    panel.classList.remove("hidden");
    if (typeof renderThemeSwatches === "function") renderThemeSwatches();
    if (typeof renderChimeSwatches === "function") renderChimeSwatches();
    const sfx = document.getElementById("opt-sfx-enabled");
    const lus = document.getElementById("opt-levelup-sound");
    const conf = document.getElementById("opt-confetti");
    if (sfx) sfx.checked = data.sfxEnabled !== false;
    if (lus) lus.checked = data.levelUpSoundEnabled !== false;
    const confUnlocked = typeof hasReward === "function" && hasReward("confetti");
    if (conf) {
        conf.disabled = !confUnlocked;
        conf.checked = confUnlocked && data.confettiEnabled !== false;
    }
    const confLabel = document.getElementById("opt-confetti-label");
    if (confLabel) confLabel.textContent = confUnlocked ? "Confetti on big XP" : "Confetti on big XP (locked)";
    const confRow = document.getElementById("opt-confetti-row");
    if (confRow) confRow.classList.toggle("toggle-locked", !confUnlocked);
    renderCosmeticsList();
}

function closeAppCustomiser() {
    const panel = document.getElementById("app-customiser-panel");
    if (panel) panel.classList.add("hidden");
}

function toggleSfxOption() {
    const el = document.getElementById("opt-sfx-enabled");
    data.sfxEnabled = el ? el.checked : true;
    saveData();
}
function toggleLevelUpSound() {
    const el = document.getElementById("opt-levelup-sound");
    data.levelUpSoundEnabled = el ? el.checked : true;
    saveData();
}
function toggleConfettiOption() {
    if (typeof hasReward === "function" && !hasReward("confetti")) {
        showToast("🔒 Unlock Confetti Celebration first", "warn");
        const el = document.getElementById("opt-confetti");
        if (el) el.checked = false;
        return;
    }
    const el = document.getElementById("opt-confetti");
    data.confettiEnabled = el ? !!el.checked : true;
    saveData();
    showToast(data.confettiEnabled ? "Confetti on" : "Confetti off", "info");
}

const COSMETIC_CATALOG = [
    { id: "cosmetic_particles", name: "XP Particles", desc: "Floating particles on XP gain", rewardId: "cosmetic_particles" },
    { id: "cosmetic_streakfire", name: "Streak Fire", desc: "Fire animation on long streaks", rewardId: "cosmetic_streakfire" },
    { id: "cosmetic_crate_trail", name: "Stardust Trail", desc: "Bright star cluster on completed blocks (crate only)", crateOnly: true },
    { id: "cosmetic_crate_checkmark", name: "Emerald Check", desc: "Glowing check mark on completed blocks (crate only)", crateOnly: true },
    { id: "cosmetic_crate_orbit", name: "Orbit Mark", desc: "Cyan orbit glyph on completed blocks (crate only)", crateOnly: true },
];

function isCosmeticUnlocked(c) {
    if (!c) return false;
    if (c.crateOnly || String(c.id || "").startsWith("cosmetic_crate_")) {
        return typeof isCrateUnlocked === "function" && isCrateUnlocked(c.id);
    }
    const r = REWARD_CATALOG.find(x => x.id === c.rewardId);
    if (!r) return true;
    const info = getLevelInfo(data.xp || 0);
    return info.levelIndex >= r.atLevel;
}

function renderCosmeticsList() {
    const box = document.getElementById("cosmetics-list");
    if (!box) return;
    data.activeCosmetics = data.activeCosmetics || [];
    box.innerHTML = COSMETIC_CATALOG.map((c) => {
        const unlocked = c.alwaysOn || isCosmeticUnlocked(c);
        const active = c.alwaysOn || data.activeCosmetics.includes(c.id);
        const lockLabel = c.alwaysOn ? "Always on" : (c.crateOnly ? "Crate" : "Rank");
        const disabled = !unlocked || c.alwaysOn;
        return `<div class="cosmetic-row ${active ? "active" : ""} ${unlocked ? "" : "locked"}" ${disabled ? "" : `onclick="toggleCosmetic('${c.id}')"`}>
            <div class="cosmetic-main">
                <strong>${c.name}</strong>
                <span class="cosmetic-desc">${c.desc}</span>
            </div>
            <span class="cos-badge">${unlocked ? (c.alwaysOn ? "ON" : (active ? "Active" : "Off")) : "🔒 " + lockLabel}</span>
        </div>`;
    }).join("");
}

function toggleCosmetic(id) {
    const c = COSMETIC_CATALOG.find(x => x.id === id);
    if (c && c.alwaysOn) {
        showToast("Block Glow stays on by default", "info");
        return;
    }
    if (c && !isCosmeticUnlocked(c)) {
        showToast(c.crateOnly ? "🔒 Unlock this from crates first" : "🔒 Level up to unlock this cosmetic", "warn");
        return;
    }
    data.activeCosmetics = data.activeCosmetics || [];
    const i = data.activeCosmetics.indexOf(id);
    if (i >= 0) data.activeCosmetics.splice(i, 1);
    else data.activeCosmetics.push(id);
    saveData();
    renderCosmeticsList();
    applyActiveCosmetics();
}

function applyActiveCosmetics() {
    data.activeCosmetics = data.activeCosmetics || [];
    document.body.classList.toggle("cos-particles", data.activeCosmetics.includes("cosmetic_particles"));
    document.body.classList.add("cos-glow");
    const fireOn = data.activeCosmetics.includes("cosmetic_streakfire") && (data.streak || 0) >= 7;
    document.body.classList.toggle("cos-streakfire", fireOn);
    document.body.classList.toggle("cos-stardust", data.activeCosmetics.includes("cosmetic_crate_trail"));
    document.body.classList.toggle("cos-checkmark", data.activeCosmetics.includes("cosmetic_crate_checkmark"));
    document.body.classList.toggle("cos-orbit", data.activeCosmetics.includes("cosmetic_crate_orbit"));
    try {
        const el = document.getElementById("progress-streak");
        if (el) {
            el.classList.toggle("streak-fire-on", fireOn);
            const n = data.streak || 0;
            el.textContent = "Streak: " + n;
        }
    } catch (e) {}
    try {
        const pill = document.getElementById("xp-pill");
        if (pill) {
            let badge = document.getElementById("xp-streak-fire");
            if (fireOn) {
                if (!badge) {
                    badge = document.createElement("span");
                    badge.id = "xp-streak-fire";
                    badge.className = "xp-streak-fire";
                    badge.title = "Streak fire";
                    pill.insertBefore(badge, pill.firstChild);
                }
                badge.innerHTML = '<span class="xp-streak-flame">🔥</span><span class="xp-streak-num">' + (data.streak || 0) + '</span>';
                badge.classList.add("on");
            } else if (badge) {
                badge.remove();
            }
        }
    } catch (e) {}
}

(function patchUpdateXPDisplay() {
    const orig = typeof updateXPDisplay === "function" ? updateXPDisplay : null;
    if (!orig) return;
    window.updateXPDisplay = function() {
        orig.apply(this, arguments);
        const div = document.getElementById("xp-pill-divisions");
        if (!div) return;
        const info = getLevelInfo(data.xp || 0);
        const segs = 5;
        const filled = Math.round((info.progress || 0) * segs);
        let html = "";
        for (let i = 0; i < segs; i++) {
            html += `<span class="${i < filled ? "filled" : ""}"></span>`;
        }
        div.innerHTML = html;
    };
})();

(function patchFinishAuth() {
    const orig = typeof finishAuth === "function" ? finishAuth : null;
    if (!orig) return;
    window.finishAuth = function() {
        orig.apply(this, arguments);
        setTimeout(() => {
            try { checkOverdueTodosOnLogin(); } catch (e) { console.error(e); }
            try { applyActiveCosmetics(); } catch (e) {}
        }, 600);
    };
})();

let _calUrgencyTimer = null;

let _calYearlyEditId = null;

function calOpenAddYearly() {
    _calYearlyEditId = null;
    const titleEl = document.getElementById("cal-yearly-modal-title");
    if (titleEl) titleEl.textContent = "Yearly Event";
    const t = document.getElementById("cal-yearly-title");
    const d = document.getElementById("cal-yearly-date");
    const n = document.getElementById("cal-yearly-notes");
    if (t) t.value = "";
    if (d) d.value = (typeof _calSelected !== "undefined" && _calSelected) ? _calSelected : isoDate();
    if (n) n.value = "";
    const m = document.getElementById("cal-yearly-modal");
    if (m) m.classList.remove("hidden");
}

function calOpenEditYearly(id) {
    const ev = (data.calendarEvents || []).find(e => e.id === id);
    if (!ev) return;
    _calYearlyEditId = id;
    const titleEl = document.getElementById("cal-yearly-modal-title");
    if (titleEl) titleEl.textContent = "Edit Yearly Event";
    const t = document.getElementById("cal-yearly-title");
    const d = document.getElementById("cal-yearly-date");
    const n = document.getElementById("cal-yearly-notes");
    if (t) t.value = ev.title || "";
    if (d) d.value = ev.date || "";
    if (n) n.value = ev.notes || "";
    const m = document.getElementById("cal-yearly-modal");
    if (m) m.classList.remove("hidden");
}

function closeCalYearlyModal() {
    const m = document.getElementById("cal-yearly-modal");
    if (m) m.classList.add("hidden");
    _calYearlyEditId = null;
}

function calSaveYearly() {
    const title = ((document.getElementById("cal-yearly-title") || {}).value || "").trim();
    const date = (document.getElementById("cal-yearly-date") || {}).value || "";
    const notes = ((document.getElementById("cal-yearly-notes") || {}).value || "").trim();
    if (!title || !date) {
        showToast("Title and date are required", "warn");
        return;
    }
    data.calendarEvents = data.calendarEvents || [];
    if (_calYearlyEditId) {
        const ev = data.calendarEvents.find(e => e.id === _calYearlyEditId);
        if (ev) {
            ev.title = title;
            ev.date = date;
            ev.notes = notes;
            ev.yearly = true;
            ev.allDay = true;
            ev.start = null;
            ev.end = null;
        }
    } else {
        data.calendarEvents.push({
            id: Date.now() + Math.random().toString(36).slice(2, 7),
            title,
            date,
            notes,
            yearly: true,
            allDay: true,
            start: null,
            end: null
        });
    }
    if (typeof _calSelected !== "undefined") _calSelected = date;
    saveData();
    closeCalYearlyModal();
    if (typeof renderCalendarYear === "function") renderCalendarYear();
    if (typeof renderCalDayPanel === "function") renderCalDayPanel();
    showToast("🔁 Yearly event saved", "info");
}

function updateCalendarUrgency() {
    if (typeof data === "undefined" || !data) return;
    const btn = document.getElementById("calendar-btn");
    data.calendarEvents = data.calendarEvents || [];
    const now = new Date();
    const iso = isoDate(now);
    const nowM = now.getHours() * 60 + now.getMinutes();
    let anyNear = false;
    let anyImminent = false;

    data.calendarEvents.forEach(ev => {
        if (!calEventMatchesDay(ev, iso)) return;
        const s = timeToMinutes(ev.start || "00:00");
        const e = timeToMinutes(ev.end || ev.start || "00:00");

        if (s - nowM <= 180 && nowM <= e + 60) anyNear = true;

        if (s - nowM >= 0 && s - nowM <= 30) anyImminent = true;
        else if (nowM >= s && nowM <= e && (e - nowM) <= 30) anyImminent = true;
    });

    if (btn) {
        btn.classList.toggle("has-urgent", anyNear);
        btn.classList.toggle("shiver", anyImminent);
    }

    _missedEventQueue = collectMissedCalendarEvents().slice(0, 3);
    showNextMissedCalendarEventPopup();
}


const MISSED_EVENT_GRACE_MS = 5 * 60 * 1000;
const MISSED_EVENT_LOOKBACK_MS = 48 * 60 * 60 * 1000;

let _missedEventQueue = [];
let _missedEventAskedThisSession = {};

function missedEventEndMs(ev) {
    if (!ev || !ev.date || !ev.end) return null;
    const m = /^(\d{1,2}):(\d{2})$/.exec(String(ev.end).trim());
    if (!m) return null;
    const d = new Date(ev.date + "T00:00:00");
    if (isNaN(d.getTime())) return null;
    d.setHours(parseInt(m[1], 10), parseInt(m[2], 10), 0, 0);
    return d.getTime();
}

function missedEventHandled(ev) {
    if (!ev || !ev.id) return true;
    if (ev.missedAnswered) return true;
    if (_missedEventAskedThisSession[ev.id]) return true;
    const answers = data.missedEventAnswers || {};
    if (answers[ev.id]) return true;
    const list = data.dismissedMissedEvents || [];
    if (!list.includes(ev.id)) return false;
    const end = missedEventEndMs(ev);
    const age = end ? (Date.now() - end) : Infinity;
    return !(age > 0 && age <= MISSED_EVENT_LOOKBACK_MS);
}

function collectMissedCalendarEvents() {
    const out = [];
    const now = Date.now();
    (data.calendarEvents || []).forEach(ev => {
        if (!ev || !ev.id) return;
        if (ev.yearly || ev.allDay) return;
        if (!ev.start || !ev.end) return;
        const end = missedEventEndMs(ev);
        if (!end) return;
        const age = now - end;
        if (age < MISSED_EVENT_GRACE_MS) return;
        if (age > MISSED_EVENT_LOOKBACK_MS) return;
        if (missedEventHandled(ev)) return;
        out.push(ev);
    });
    out.sort((a, b) => (missedEventEndMs(a) || 0) - (missedEventEndMs(b) || 0));
    return out;
}

function missedEventAgoText(endMs) {
    const mins = Math.max(1, Math.floor((Date.now() - endMs) / 60000));
    if (mins < 60) return mins + " min ago";
    const hours = Math.floor(mins / 60);
    const rest = mins % 60;
    if (hours < 24) return rest ? (hours + "h " + rest + "m ago") : (hours + "h ago");
    const days = Math.floor(hours / 24);
    return days === 1 ? "yesterday" : (days + " days ago");
}

function missedEventDayLabel(dateStr) {
    try {
        const d = new Date(dateStr + "T00:00:00");
        if (isNaN(d.getTime())) return dateStr || "";
        if (dateStr === isoDate()) return "Today";
        if (dateStr === isoDate(new Date(Date.now() - 86400000))) return "Yesterday";
        return d.toLocaleDateString(undefined, { weekday: "short", day: "numeric", month: "short" });
    } catch (e) { return dateStr || ""; }
}

function markMissedEventAnswered(evId, action) {
    if (!evId) return;
    data.dismissedMissedEvents = data.dismissedMissedEvents || [];
    if (!data.dismissedMissedEvents.includes(evId)) data.dismissedMissedEvents.push(evId);
    data.missedEventAnswers = data.missedEventAnswers || {};
    data.missedEventAnswers[evId] = { action: action || "kept", at: Date.now() };
    const ev = (data.calendarEvents || []).find(e => e && e.id === evId);
    if (ev) {
        ev.missedAnswered = true;
        ev.missedAnswer = action || "kept";
    }
    try { saveData(); } catch (e) {}
}

function markMissedEventDismissed(evId) { markMissedEventAnswered(evId, "dismissed"); }

function showNextMissedCalendarEventPopup() {
    if (document.getElementById("missed-event-popup")) return;
    try {
        const auth = document.getElementById("auth-screen");
        if (auth && !auth.classList.contains("hidden") && !currentUser) return;
        if (typeof isTutorialActive === "function" && isTutorialActive()) return;
    } catch (e) {}
    while (_missedEventQueue.length) {
        const ev = _missedEventQueue.shift();
        if (!ev || missedEventHandled(ev)) continue;
        showMissedCalendarEventPopup(ev);
        return;
    }
}

function showMissedCalendarEventPopup(ev) {
    if (!ev || !ev.id) return;
    if (document.getElementById("missed-event-popup")) return;
    if (missedEventHandled(ev)) return;

    _missedEventAskedThisSession[ev.id] = true;

    const name = typeof getDisplayFirstName === "function" ? getDisplayFirstName() : "there";
    const title = String(ev.title || "your event");
    const endMs = missedEventEndMs(ev) || Date.now();
    const ago = missedEventAgoText(endMs);
    const dayLabel = missedEventDayLabel(ev.date);

    const popup = document.createElement("div");
    popup.id = "missed-event-popup";
    popup.className = "missed-event-popup";

    const card = document.createElement("div");
    card.className = "missed-event-card";
    card.setAttribute("role", "dialog");
    card.setAttribute("aria-modal", "true");
    card.setAttribute("aria-labelledby", "missed-event-heading");
    card.innerHTML = `
        <div class="missed-event-top">
            <div class="missed-event-icon">⏰</div>
            <div class="missed-event-toptext">
                <h3 class="missed-event-heading" id="missed-event-heading">Did you finish this?</h3>
                <p class="missed-event-sub"></p>
            </div>
        </div>
        <div class="missed-event-name"></div>
        <div class="missed-event-meta">
            <span class="missed-event-chip missed-event-chip-time"></span>
            <span class="missed-event-chip missed-event-chip-day"></span>
        </div>
        <p class="missed-event-line"></p>
        <div class="missed-event-actions">
            <button type="button" class="missed-event-btn is-primary" data-act="yes">Yes, done — clear it</button>
            <button type="button" class="missed-event-btn" data-act="resched">Reschedule</button>
            <button type="button" class="missed-event-btn is-ghost" data-act="del">Delete it</button>
        </div>
        <button type="button" class="missed-event-skip" data-act="keep">Keep it and don't ask again</button>`;
    card.querySelector(".missed-event-sub").textContent = "This event ended " + ago;
    card.querySelector(".missed-event-name").textContent = title;
    card.querySelector(".missed-event-chip-time").textContent = (ev.start || "?") + " – " + (ev.end || "?");
    card.querySelector(".missed-event-chip-day").textContent = dayLabel;
    card.querySelector(".missed-event-line").textContent =
        "Hey " + name + ", “" + title + "” has already ended. Were you able to complete it?";
    popup.appendChild(card);
    document.body.appendChild(popup);

    const close = () => { if (popup.parentNode) popup.remove(); };
    const next = () => { setTimeout(() => { try { showNextMissedCalendarEventPopup(); } catch (e) {} }, 260); };

    popup.addEventListener("click", (e) => {
        const btn = e.target.closest("[data-act]");
        if (!btn) {
            if (e.target === popup) { close(); next(); }
            return;
        }
        e.preventDefault();
        e.stopPropagation();
        const act = btn.dataset.act;
        const eventId = ev.id;

        if (act === "yes" || act === "del") {
            data.calendarEvents = (data.calendarEvents || []).filter(x => x && x.id !== eventId);
            markMissedEventAnswered(eventId, act);
            saveData();
            if (typeof renderCalendarYear === "function") renderCalendarYear();
            if (typeof renderCalDayPanel === "function") renderCalDayPanel();
            showToast(act === "yes" ? "Nice, event cleared" : "Event deleted", "info");
            close();
            next();
        } else if (act === "resched") {
            markMissedEventAnswered(eventId, "resched");
            close();
            if (typeof openCalendarPage === "function") openCalendarPage();
            _calSelected = ev.date;
            if (typeof renderCalendarYear === "function") renderCalendarYear();
            if (typeof renderCalDayPanel === "function") renderCalDayPanel();
            if (typeof calOpenEditEvent === "function") calOpenEditEvent(eventId);
            showToast("Pick a new date/time and save", "info");
        } else if (act === "keep") {
            markMissedEventAnswered(eventId, "keep");
            close();
            showToast("Event kept", "info");
            next();
        }
    });

    const onKey = (e) => {
        if (e.key !== "Escape") return;
        document.removeEventListener("keydown", onKey);
        close();
        next();
    };
    document.addEventListener("keydown", onKey);
}

function startCalendarUrgencyWatcher() {
    if (_calUrgencyTimer) clearInterval(_calUrgencyTimer);
    updateCalendarUrgency();
    _calUrgencyTimer = setInterval(updateCalendarUrgency, 30 * 1000);
}

if (typeof window !== "undefined" && typeof document !== "undefined") {
    window.addEventListener("focus", () => { try { updateCalendarUrgency(); } catch (e) {} });
    document.addEventListener("visibilitychange", () => {
        if (document.visibilityState !== "visible") return;
        try { updateCalendarUrgency(); } catch (e) {}
    });
}

(function patchFinishAuthUrgency() {
    const prev = window.finishAuth;
    if (typeof prev !== "function") return;
    window.finishAuth = function() {
        prev.apply(this, arguments);
        setTimeout(() => {
            try { startCalendarUrgencyWatcher(); } catch (e) { console.error(e); }
        }, 800);
    };
})();

setTimeout(() => {
    try {
        if (document.getElementById("auth-screen")?.classList.contains("hidden") ||
            !document.getElementById("auth-screen") ||
            currentUser) {
            startCalendarUrgencyWatcher();
        }
    } catch (e) {}
}, 1500);


function openWidgetCustomiser() {
    if (typeof showToast === "function") showToast("Widget customiser has been removed", "info");
}

function closeWidgetCustomiser() { }

function setWidgetScene() { }

function getWidgetEl(id) {
    return document.querySelector(`[data-widget="${id}"]`);
}

function clearWidgetInlineStyles(el) {
    if (!el) return;
    el.classList.remove("widget-repositioned", "widget-dragging");
    el.style.position = "";
    el.style.left = "";
    el.style.top = "";
    el.style.right = "";
    el.style.bottom = "";
    el.style.margin = "";
    el.style.width = "";
    el.style.height = "";
    el.style.zIndex = "";
    el.style.transform = "";
}

function ensureWidgetFab() { }

function startWidgetDragMode() {
    if (typeof showToast === "function") showToast("Widget dragging has been removed", "info");
}

function stopWidgetDragMode() { }

function onWidgetPointerDown() { }
function onWidgetPointerMove() { }
function onWidgetPointerUp() { }

function applyWidgetLayout() {
    try {
        const hadLayout = data.widgetLayout && Object.keys(data.widgetLayout).length > 0;
        document.querySelectorAll("[data-widget]").forEach(clearWidgetInlineStyles);
        document.body.classList.remove("widget-drag-mode");
        const fab = document.getElementById("widget-drag-fab");
        if (fab) fab.remove();
        if (hadLayout) {
            data.widgetLayout = {};
            try { saveData(); } catch (e) {}
        }
    } catch (e) {}
}

function resetWidgetLayout() { applyWidgetLayout(); }
function resetAllWidgetLayouts() { applyWidgetLayout(); }

(function patchFinishAuthWidgets() {
    const prev = window.finishAuth;
    if (typeof prev !== "function") return;
    window.finishAuth = function() {
        prev.apply(this, arguments);
        setTimeout(() => { try { applyWidgetLayout(); } catch (e) { console.error(e); } }, 500);
    };
})();

setTimeout(() => {
    try {
        if (currentUser || document.getElementById("auth-screen")?.classList.contains("hidden")) {
            applyWidgetLayout();
        }
    } catch (e) {}
}, 1200);

let _wasOnline = typeof navigator !== "undefined" ? navigator.onLine : true;
let _offlineBannerShown = false;

function isCloudProfile() {
    return !!(currentUser && typeof isLocalProfile === "function" && !isLocalProfile());
}

async function writeOfflineSyncFile() {
    if (!isCloudProfile()) return;
    try {
        const base = MUSIC_API().replace(/\/$/, "");
        await fetch(base + "/api/offline-sync", {
            method: "PUT",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
                userId: currentUser,
                email: null,
                data: data
            }),
            signal: AbortSignal.timeout(4000)
        });
        console.log("[offline] queued to Offline-Sync.json");
    } catch (e) {
        console.warn("[offline] could not write Offline-Sync.json", e);
        try {
            localStorage.setItem("momento_offline_queue_" + currentUser, JSON.stringify({
                updatedAt: Date.now(),
                data
            }));
        } catch (e2) {}
    }
}

async function flushOfflineSyncToCloud() {
    if (!isCloudProfile() || !supabaseClient || !navigator.onLine) return;
    let queued = null;
    try {
        const base = MUSIC_API().replace(/\/$/, "");
        const res = await fetch(base + "/api/offline-sync", { signal: AbortSignal.timeout(4000) });
        if (res.ok) queued = await res.json();
    } catch (e) {
        try {
            const raw = localStorage.getItem("momento_offline_queue_" + currentUser);
            if (raw) queued = JSON.parse(raw);
        } catch (e2) {}
    }
    if (!queued || !queued.data) return;

    if (queued.userId && queued.userId !== currentUser) return;
    try {
        data = Object.assign(data, queued.data);
        const { error } = await supabaseClient
            .from("profiles")
            .update({ app_data: data })
            .eq("id", currentUser);
        if (error) throw error;
        try {
            const base = MUSIC_API().replace(/\/$/, "");
            await fetch(base + "/api/offline-sync", { method: "DELETE" });
        } catch (e) {}
        try { localStorage.removeItem("momento_offline_queue_" + currentUser); } catch (e) {}
        showToast("Cloud sync restored from offline changes", "info");
        if (typeof renderAll === "function") renderAll();
        else if (typeof updateXPDisplay === "function") updateXPDisplay();
    } catch (e) {
        console.warn("[offline] flush failed", e);
    }
}

function showOfflineLoginHint() {
    if (_offlineBannerShown) return;
    _offlineBannerShown = true;
    const auth = document.getElementById("auth-screen");
    if (auth && !auth.classList.contains("hidden")) {
        showToast("Offline, use a local account instead", "warn");

        try {
            const toggle = document.getElementById("local-auth-toggle");
            if (toggle && typeof toggle.click === "function") {
                const form = document.getElementById("auth-form");
                if (form && form.classList.contains("hidden")) toggle.click();
            }
        } catch (e) {}
    }
}

function onConnectivityChange() {
    const online = navigator.onLine;
    if (!online && _wasOnline) {
        showToast("You're offline", "warn");
        if (isCloudProfile()) {
            showToast("Changes will save to Offline-Sync until you're back online", "info");
            writeOfflineSyncFile();
        } else {
            const auth = document.getElementById("auth-screen");
            if (auth && !auth.classList.contains("hidden")) showOfflineLoginHint();
        }
    }
    if (online && !_wasOnline) {
        showToast("Back online", "info");
        if (isCloudProfile()) flushOfflineSyncToCloud();
    }
    _wasOnline = online;
}

function initOfflineGuards() {
    window.addEventListener("online", onConnectivityChange);
    window.addEventListener("offline", onConnectivityChange);
    if (!navigator.onLine) {
        setTimeout(() => {
            const auth = document.getElementById("auth-screen");
            if (auth && !auth.classList.contains("hidden")) showOfflineLoginHint();
        }, 600);
    } else if (isCloudProfile()) {
        setTimeout(() => flushOfflineSyncToCloud(), 1500);
    }
}

(function patchSaveDataOffline() {
    const orig = saveData;
    window.saveData = async function() {
        const result = await orig.apply(this, arguments);
        if (isCloudProfile() && !navigator.onLine) {
            await writeOfflineSyncFile();
        }
        return result;
    };
})();

setTimeout(initOfflineGuards, 400);
setTimeout(() => { try { applyMusicLoopState(); } catch (e) {} }, 800);

const CRATE_TIERS = [
    {
        id: "standard",
        name: "Standard Crate",
        icon: "📦",
        keys: 1,
        desc: "Classic odds, common through mythical",
        minRarity: null,
        weights: { common: 700, uncommon: 180, rare: 70, legendary: 28, mythical: 8 },
        accent: "#22c55e"
    },
    {
        id: "vip",
        name: "VIP Crate",
        icon: "💎",
        keys: 3,
        desc: "Better odds on higher tiers",
        minRarity: null,
        weights: { common: 400, uncommon: 280, rare: 160, legendary: 100, mythical: 40 },
        accent: "#3b82f6"
    },
    {
        id: "deluxe",
        name: "Deluxe Crate",
        icon: "🎁",
        keys: 7,
        desc: "Uncommon or above only",
        minRarity: "uncommon",
        weights: { uncommon: 380, rare: 320, legendary: 220, mythical: 80 },
        accent: "#a855f7"
    },
    {
        id: "elite",
        name: "Elite Crate",
        icon: "👑",
        keys: 10,
        desc: "Rare or above only",
        minRarity: "rare",
        weights: { rare: 580, legendary: 380, mythical: 200 },
        accent: "#eab308"
    },
    {
        id: "mythic_vault",
        name: "Mythic Vault",
        icon: "🔮",
        keys: 15,
        desc: "Guaranteed Legendary+",
        minRarity: "legendary",
        weights: { legendary: 620, mythical: 380 },
        accent: "#ef4444"
    }
];

const CRATE_RARITY_WEIGHTS = {
    common: 700,
    uncommon: 180,
    rare: 70,
    legendary: 28,
    mythical: 8
};

const CRATE_LOOT = {

    common: [
        { type: "xp_range", min: 50, max: 100 }
    ],
    uncommon: [
        { type: "xp_range", min: 100, max: 300 },
        { type: "keys", amount: 1, label: "+1 Crate Key" },
        { type: "cosmetic", id: "theme_crate_softcyan", label: "Soft Cyan Theme" },
        { type: "cosmetic", id: "theme_crate_softrose", label: "Soft Rose Theme" }
    ],
    rare: [
        { type: "xp_range", min: 400, max: 800 },
        { type: "booster", label: "XP Booster" },
        { type: "booster", label: "XP Booster" },
        { type: "booster", label: "XP Booster" },
        { type: "cosmetic", id: "theme_crate_softteal", label: "Soft Teal Theme" },
        { type: "cosmetic", id: "theme_crate_softsand", label: "Soft Sand Theme" }
    ],
    legendary: [
        { type: "xp_range", min: 1000, max: 2000 },
        { type: "booster", label: "XP Booster" },
        { type: "booster", label: "XP Booster" },
        { type: "cosmetic", id: "clock_crate_crystal", label: "Crystal Clock" },
        { type: "cosmetic", id: "clock_crate_ember", label: "Ember Clock" },

        { type: "keys", amount: 15, label: "+15 Crate Keys", weight: 1 },
        { type: "keys", amount: 18, label: "+18 Crate Keys", weight: 1 },
        { type: "keys", amount: 20, label: "+20 Crate Keys", weight: 1 }
    ],
    mythical: [
        { type: "xp_range", min: 2000, max: 4000 },
        { type: "booster", label: "XP Booster" },
        { type: "booster", label: "XP Booster" },
        { type: "cosmetic", id: "theme_crate_void", label: "Void Pulse Theme" },
        { type: "cosmetic", id: "theme_crate_aurora", label: "Aurora Theme" },
        { type: "cosmetic", id: "theme_crate_cobalt", label: "Cobalt Theme" },
        { type: "cosmetic", id: "theme_crate_solar", label: "Solar Flare Theme" },
        { type: "cosmetic", id: "theme_crate_orchid", label: "Orchid Theme" },
        { type: "cosmetic", id: "theme_crate_emberglass", label: "Emberglass Theme" },
        { type: "cosmetic", id: "theme_crate_mintnight", label: "Mint Night Theme" },
        { type: "cosmetic", id: "theme_crate_nebula", label: "Nebula Drift Theme" },
        { type: "cosmetic", id: "chime_crate_prism", label: "Prism Chime" },
        { type: "cosmetic", id: "chime_crate_thunder", label: "Thunder Chime" },
        { type: "cosmetic", id: "cosmetic_crate_trail", label: "Stardust Trail" },
        { type: "cosmetic", id: "cosmetic_crate_checkmark", label: "Emerald Check" },
        { type: "cosmetic", id: "cosmetic_crate_orbit", label: "Orbit Mark" },
        { type: "cosmetic", id: "clock_crate_celestial", label: "Celestial Clock" },
        { type: "cosmetic", id: "clock_crate_crystal", label: "Crystal Clock" },
        { type: "cosmetic", id: "clock_crate_ember", label: "Ember Clock" },
        { type: "cosmetic", id: "clock_crate_voidgate", label: "Void Gate Clock" },
        { type: "cosmetic", id: "clock_crate_aurora", label: "Aurora Arc Clock" },

        { type: "keys", amount: 15, label: "+15 Crate Keys", weight: 1 },
        { type: "keys", amount: 18, label: "+18 Crate Keys", weight: 1 },
        { type: "keys", amount: 20, label: "+20 Crate Keys", weight: 1 }
    ]
};

function rollXpInRange(min, max) {
    const lo = Math.min(min, max);
    const hi = Math.max(min, max);
    const amount = Math.floor(lo + Math.random() * (hi - lo + 1));
    return { type: "xp", amount, label: `+${amount} XP` };
}

const CRATE_ONLY_THEMES = [
    { id: "theme_crate_void", name: "Void Pulse", color: "#7c3aed", gradient: "linear-gradient(135deg,#0f0c29,#302b63,#24243e)", crateOnly: true },
    { id: "theme_crate_solar", name: "Solar Flare", color: "#f97316", gradient: "linear-gradient(135deg,#f97316,#ef4444,#fbbf24)", crateOnly: true },
    { id: "theme_crate_nebula", name: "Nebula Drift", color: "#ec4899", gradient: "linear-gradient(135deg,#4c1d95,#db2777,#6366f1)", crateOnly: true },
    { id: "theme_crate_softcyan", name: "Soft Cyan", color: "#22d3ee", crateOnly: true },
    { id: "theme_crate_softrose", name: "Soft Rose", color: "#fb7185", crateOnly: true },
    { id: "theme_crate_softteal", name: "Soft Teal", color: "#2dd4bf", crateOnly: true },
    { id: "theme_crate_softsand", name: "Soft Sand", color: "#d2b48c", crateOnly: true }
];

function ensureCrateData() {
    data.todoSlotBonus = Number(data.todoSlotBonus) || 0;
    data.customRankTitle = data.customRankTitle || "";
    data.profileFlair = data.profileFlair || "";
    data.themeAliases = data.themeAliases || {};

    data.crateKeys = Number(data.crateKeys) || 0;
    data.cratesOpened = Number(data.cratesOpened) || 0;
    data.crateHistory = data.crateHistory || [];
    data.boosterInventory = data.boosterInventory || [];
    data.crateUnlocks = data.crateUnlocks || [];
    if (data.activeBooster && data.activeBooster.expiresAt && Date.now() > data.activeBooster.expiresAt) {
        data.activeBooster = null;
    }
    data.boosterInventory = (data.boosterInventory || []).filter(b => !b.expiresAt || b.expiresAt > Date.now() || !b.activated);
}

function isCrateUnlocked(id) {
    return (data.crateUnlocks || []).includes(id);
}

function rollCrateRarity(weights) {
    const w = weights || CRATE_RARITY_WEIGHTS;
    const entries = Object.entries(w);
    const total = entries.reduce((s, [, weight]) => s + weight, 0);
    let r = Math.random() * total;
    for (const [name, weight] of entries) {
        r -= weight;
        if (r <= 0) return name;
    }
    return entries[entries.length - 1][0];
}

function rollCrateLoot(rarity) {
    const pool = CRATE_LOOT[rarity] || CRATE_LOOT.common;

    const available = pool.filter(p => {
        if (p.type === "cosmetic" && p.id && isCrateUnlocked(p.id)) return false;
        return true;
    });

    let use = available.length ? available : pool.filter(p => p.type !== "cosmetic");
    if (!use.length) {

        const bands = {
            common: [50, 100], uncommon: [100, 300], rare: [400, 800],
            legendary: [1000, 2000], mythical: [2000, 4000]
        };
        const [a, b] = bands[rarity] || [50, 100];
        return rollXpInRange(a, b);
    }

    const weights = use.map(p => {
        if (p.type === "keys" && (p.amount || 0) >= 15) return p.weight || 1;
        if (p.type === "xp_range") return 4;
        return p.weight || 3;
    });
    const total = weights.reduce((s, w) => s + w, 0);
    let r = Math.random() * total;
    let pick = use[0];
    for (let i = 0; i < use.length; i++) {
        r -= weights[i];
        if (r <= 0) { pick = use[i]; break; }
    }
    if (pick.type === "xp_range") return rollXpInRange(pick.min, pick.max);
    return pick;
}

function tryGrantCrateKey(chance, reason) {
    if (Math.random() > chance) return false;
    ensureCrateData();
    data.crateKeys += 1;
    saveData();
    updateCrateKeysBadge();
    showToast(`🔑 Crate key found! (${reason})`, "info");
    try { playRewardSound("complete"); } catch (e) {}
    return true;
}

function updateCrateKeysBadge() {
    ensureCrateData();
    const keys = data.crateKeys || 0;
    const el = document.getElementById("crate-keys-badge");
    if (el) el.textContent = "";
    const pk = document.getElementById("xp-pill-keys-count");
    if (pk) pk.textContent = String(keys);
    const c = document.getElementById("crate-keys-count");
    if (c) c.textContent = String(keys);
    const o = document.getElementById("crate-opened-count");
    if (o) o.textContent = String(data.cratesOpened || 0);
    renderCrateTierCards();
}

function renderCrateTierCards() {
    const grid = document.getElementById("crates-tier-grid");
    if (!grid) return;
    ensureCrateData();
    const keys = data.crateKeys || 0;
    grid.innerHTML = CRATE_TIERS.map(t => {
        const can = keys >= t.keys;
        return `<button type="button" class="crate-tier-card ${can ? "" : "disabled"}" style="--tier-accent:${t.accent}"
            ${can ? `onclick="openCrateTier('${t.id}')"` : "disabled"}
            title="${t.desc}">
            <span class="crate-tier-icon" aria-hidden="true">${t.icon}</span>
            <div class="crate-tier-name">${t.name}</div>
            <div class="crate-tier-cost">🔑 ${t.keys} keys</div>
            <div class="crate-tier-desc">${t.desc}</div>
        </button>`;
    }).join("");
}

let crateSpinning = false;

function openCratesPage() {
    if (typeof isOldManMode === "function" && isOldManMode()) { if (typeof showToast === "function") showToast("Hidden in Old man mode", "info"); return; }
    ensureCrateData();
    const page = document.getElementById("crates-page");
    if (!page) return;
    setAppScreenState("crates-page", true);
    updateCrateKeysBadge();
    renderCrateHistory();
    const overlay = document.getElementById("crate-spin-overlay");
    if (overlay && !crateSpinning) overlay.classList.add("hidden");
}

function closeCratesPage() {
    setAppScreenState("crates-page", false);
}

function openBoostersPage() {
    if (typeof isOldManMode === "function" && isOldManMode()) { if (typeof showToast === "function") showToast("Hidden in Old man mode", "info"); return; }
    ensureCrateData();
    pruneBoosters();
    const page = document.getElementById("boosters-page");
    if (!page) return;
    setAppScreenState("boosters-page", true);
    renderBoostersPage();
}

function closeBoostersPage() {
    setAppScreenState("boosters-page", false);
}

function rarityColor(r) {
    return ({
        common: "#22c55e",
        uncommon: "#3b82f6",
        rare: "#eab308",
        legendary: "#ea580c",
        mythical: "#ef4444"
    })[r] || "#22c55e";
}

function randomLootPreview(weights) {
    const r = rollCrateRarity(weights);
    const loot = rollCrateLoot(r);
    return { rarity: r, loot };
}

function crateTileHtml(rarity, loot) {
    const label = (loot && loot.label) ? loot.label : rarity;
    const sub = rarity.toUpperCase();
    let deco = "";
    if (rarity === "legendary") {
        deco = `<span class="crate-tile-deco crate-tile-deco__legendary" aria-hidden="true">
            <span class="deco-gem"></span><span class="deco-gem"></span><span class="deco-gem"></span>
        </span>`;
    } else if (rarity === "mythical") {
        deco = `<span class="crate-tile-deco crate-tile-deco__mythical" aria-hidden="true">
            <span class="deco-star">✦</span><span class="deco-ring"></span><span class="deco-star">✦</span>
        </span>`;
    }
    const edge = rarityColor(rarity);
    return `<div class="crate-tile rarity-${rarity}" style="border-color:${edge};--tile-edge:${edge}">
        ${deco}
        <span class="crate-tile-rarity">${sub}</span>
        <span class="crate-tile-reward">${label}</span>
    </div>`;
}

function openCrateTier(tierId) {
    if (crateSpinning) {
        showToast("Wait for the current spin to finish", "warn");
        return;
    }
    const tier = CRATE_TIERS.find(t => t.id === tierId);
    if (!tier) return;
    ensureCrateData();
    if ((data.crateKeys || 0) < tier.keys) {
        showToast(`Need ${tier.keys} keys for ${tier.name}`, "warn");
        return;
    }
    crateSpinning = true;
    document.querySelectorAll(".crate-tier-card").forEach(b => { b.disabled = true; });
    data.crateKeys = Math.max(0, (Number(data.crateKeys) || 0) - tier.keys);
    data.cratesOpened = (data.cratesOpened || 0) + 1;
    saveData();
    updateCrateKeysBadge();

    const rarity = rollCrateRarity(tier.weights);
    const loot = rollCrateLoot(rarity);

    const titleEl = document.getElementById("crate-spin-title");
    if (titleEl) titleEl.textContent = `Opening ${tier.name}…`;

    spinCrateReel(rarity, loot, tier.weights, () => {
        grantCrateLoot(rarity, loot);
        showCrateResult(rarity, loot);
        renderCrateHistory();
        crateSpinning = false;
        document.querySelectorAll(".crate-tier-card").forEach(b => { b.disabled = false; });
        saveData();
        updateCrateKeysBadge();
        const overlay = document.getElementById("crate-spin-overlay");
        if (overlay) overlay.classList.add("hidden");
    });
}
window.openCrateTier = openCrateTier;

function playReelTick(speedFactor) {
    try {
        if (data && data.sfxEnabled === false) return;
        const ctx = typeof getMomentoAudioCtx === "function" ? getMomentoAudioCtx() : null;
        if (!ctx) return;
        if (ctx.state === "suspended" && ctx.resume) { try { ctx.resume(); } catch (e) {} }
        const now = ctx.currentTime;
        const speed = Math.max(0.08, Math.min(1, Number(speedFactor) || 0.4));

        const dur = 0.035 + speed * 0.02;
        const gain = ctx.createGain();
        gain.gain.setValueAtTime(0.0001, now);
        gain.gain.exponentialRampToValueAtTime(0.12 + speed * 0.10, now + 0.004);
        gain.gain.exponentialRampToValueAtTime(0.0001, now + dur);
        gain.connect(ctx.destination);

        const osc = ctx.createOscillator();
        osc.type = "square";
        osc.frequency.setValueAtTime(420 + speed * 380, now);
        osc.frequency.exponentialRampToValueAtTime(180 + speed * 140, now + dur);
        const oscGain = ctx.createGain();
        oscGain.gain.value = 0.5;
        osc.connect(oscGain).connect(gain);
        osc.start(now);
        osc.stop(now + dur + 0.02);

        const len = Math.floor(ctx.sampleRate * dur);
        const buffer = ctx.createBuffer(1, len, ctx.sampleRate);
        const dataBuf = buffer.getChannelData(0);
        for (let i = 0; i < len; i++) {
            dataBuf[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 3);
        }
        const noise = ctx.createBufferSource();
        noise.buffer = buffer;
        const bp = ctx.createBiquadFilter();
        bp.type = "bandpass";
        bp.frequency.value = 1500 + speed * 1400;
        bp.Q.value = 1.1;
        const nGain = ctx.createGain();
        nGain.gain.value = 0.55;
        noise.connect(bp).connect(nGain).connect(gain);
        noise.start(now);
    } catch (e) {}
}

function spinCrateReel(targetRarity, targetLoot, weights, done) {
    const overlay = document.getElementById("crate-spin-overlay");
    if (overlay) {
        overlay.classList.remove("hidden");
        overlay.setAttribute("aria-hidden", "false");
    }
    const reel = document.getElementById("crate-reel");
    if (!reel) {
        if (overlay) overlay.classList.add("hidden");
        done && done();
        return;
    }

    reel.style.transition = "none";
    reel.style.transform = "translateX(0)";
    void reel.offsetWidth;

    const TILE_COUNT_BEFORE = 52;
    const tiles = [];
    for (let i = 0; i < TILE_COUNT_BEFORE; i++) {
        tiles.push(randomLootPreview(weights));
    }
    tiles.push({ rarity: targetRarity, loot: targetLoot });
    for (let i = 0; i < 10; i++) tiles.push(randomLootPreview(weights));

    reel.innerHTML = tiles.map(t => crateTileHtml(t.rarity, t.loot)).join("");
    reel.style.transition = "none";
    reel.style.transform = "translateX(0)";
    void reel.offsetWidth;

    const firstTile = reel.querySelector(".crate-tile");
    const secondTile = firstTile && firstTile.nextElementSibling;
    const TILE_W = firstTile ? firstTile.getBoundingClientRect().width : 130;
    const GAP = (firstTile && secondTile)
        ? Math.max(0, secondTile.getBoundingClientRect().left - firstTile.getBoundingClientRect().right)
        : 0;
    const PITCH = Math.max(1, TILE_W + GAP);

    const targetIndex = TILE_COUNT_BEFORE;
    const windowEl = reel.parentElement;
    const parentW = (windowEl && windowEl.clientWidth) || 560;
    const finalOffset = targetIndex * PITCH - (parentW / 2) + TILE_W / 2;

    const HOLD_MS = 1250;
    const PULL_MS = 720;
    const SPIN_MS = 6200;

    let lastTickIndex = null;
    let lastTickTime = 0;
    let tickFrame = 0;
    const stopTicks = () => { if (tickFrame) cancelAnimationFrame(tickFrame); tickFrame = 0; };
    const runTicks = () => {
        tickFrame = requestAnimationFrame(() => {
            const m = new DOMMatrixReadOnly(getComputedStyle(reel).transform);
            const x = m.m41;
            const idx = Math.round(((-x + parentW / 2 - TILE_W / 2)) / PITCH);
            if (idx !== lastTickIndex) {
                const now = performance.now();
                const dt = lastTickTime ? now - lastTickTime : 120;
                lastTickTime = now;
                lastTickIndex = idx;
                playReelTick(Math.max(0.1, Math.min(1, 110 / Math.max(24, dt))));
            }
            if (overlay && !overlay.classList.contains("hidden")) runTicks();
            else stopTicks();
        });
    };

    setTimeout(() => {

        const pull = 130;
        reel.style.transition = `transform ${PULL_MS}ms cubic-bezier(0.34, 1.45, 0.64, 1)`;
        reel.style.transform = `translateX(${pull}px)`;

        setTimeout(() => {
            reel.style.transition = `transform ${SPIN_MS}ms cubic-bezier(0.05, 0.9, 0.08, 1)`;
            reel.style.transform = `translateX(${-finalOffset}px)`;
            runTicks();
            setTimeout(() => {
                stopTicks();
                done && done();
            }, SPIN_MS + 150);
        }, PULL_MS + 40);
    }, HOLD_MS);
}

function grantCrateLoot(rarity, loot) {
    ensureCrateData();
    let leveledUp = false;
    let newRank = null;
    if (loot.type === "xp") {
        const beforeXp = Number(data.xp) || 0;
        const gain = Number(loot.amount) || 0;
        const infoBefore = (typeof getLevelInfo === "function") ? getLevelInfo(beforeXp) : null;
        data.xp = beforeXp + gain;
        const infoAfter = (typeof getLevelInfo === "function") ? getLevelInfo(data.xp) : null;
        if (typeof updateXPDisplay === "function") updateXPDisplay();
        if (typeof showXPPopup === "function") {
            try { showXPPopup(gain, "Crate", infoAfter); } catch (e) {}
        }
        if (infoBefore && infoAfter && infoAfter.levelIndex > infoBefore.levelIndex) {
            leveledUp = true;
            newRank = infoAfter.rank;
            try {
                if (typeof checkAndUnlockRewards === "function") checkAndUnlockRewards(infoAfter.levelIndex);
            } catch (e) {}
        }

        try { saveData(); } catch (e) {}
    } else if (loot.type === "keys") {
        data.crateKeys = (Number(data.crateKeys) || 0) + (Number(loot.amount) || 0);
        updateCrateKeysBadge();
    } else if (loot.type === "booster") {
        const dur = ({
            rare: { min: 12, max: 36 },
            legendary: { min: 18, max: 48 },
            mythical: { min: 24, max: 72 },
            uncommon: { min: 8, max: 24 },
            common: { min: 4, max: 12 }
        })[rarity] || { min: 12, max: 36 };
        const multFloor = ({ common: 1.05, uncommon: 1.1, rare: 1.1, legendary: 1.15, mythical: 1.2 })[rarity] || 1.1;
        const multCeil = 5.0;
        const luckH = 1 - Math.pow(1 - Math.random(), 2);
        const luckM = 1 - Math.pow(1 - Math.random(), 2);
        const hours = Math.round(dur.min + (dur.max - dur.min) * luckH);
        let mult = multFloor + (multCeil - multFloor) * luckM;
        mult = Math.round(mult * 20) / 20;
        if (mult < 1.05) mult = 1.05;
        if (mult > 5) mult = 5;
        const label = mult + "× XP Booster (" + hours + "h)";
        data.boosterInventory.push({
            id: "b_" + Date.now() + Math.random().toString(36).slice(2, 6),
            mult: mult,
            durationMs: hours * 3600 * 1000,
            hours: hours,
            label: label,
            obtainedAt: Date.now()
        });
        loot = Object.assign({}, loot, { label: label, mult: mult, hours: hours });
    } else if (loot.type === "cosmetic") {
        if (!data.crateUnlocks.includes(loot.id)) data.crateUnlocks.push(loot.id);
        if (String(loot.id).startsWith("cosmetic_")) {
            data.activeCosmetics = data.activeCosmetics || [];
        }
    }
    data.crateHistory = data.crateHistory || [];
    data.crateHistory.unshift({
        at: Date.now(),
        rarity,
        label: loot.label,
        type: loot.type
    });
    data.crateHistory = data.crateHistory.slice(0, 30);
    try {
        if (leveledUp) {

            if (typeof showLevelUp === "function") showLevelUp(newRank);
            playRewardSound("levelup");
        } else if (rarity === "mythical" || rarity === "legendary") {
            playRewardSound("levelup");
        } else {
            playRewardSound("complete");
        }
    } catch (e) {}
}

function showCrateResult(rarity, loot) {
    const modal = document.getElementById("crate-result-modal");
    if (!modal) return;
    const color = rarityColor(rarity);
    let actions = "";
    if (loot.type === "booster") {
        actions = `<button type="button" class="btn-save-final" onclick="closeCrateResult();openBoostersPage()">Use in Boosters</button>`;
    } else if (loot.type === "cosmetic" && String(loot.id).startsWith("theme_")) {
        actions = `<button type="button" class="btn-save-final" onclick="applyCrateTheme('${loot.id}');closeCrateResult()">Apply theme</button>`;
    } else if (loot.type === "cosmetic" && String(loot.id).startsWith("chime_")) {
        actions = `<button type="button" class="btn-save-final" onclick="applyCrateChime('${loot.id}');closeCrateResult()">Use chime</button>`;
    } else if (loot.type === "cosmetic" && String(loot.id).startsWith("clock_crate_")) {
        const clockId = String(loot.id).replace("clock_crate_", "");
        actions = `<button type="button" class="btn-save-final" onclick="applyClockTheme('${clockId}',{toast:true});closeCrateResult()">Use clock</button>`;
    } else if (loot.type === "cosmetic") {
        actions = `<button type="button" class="btn-save-final" onclick="activateCrateCosmetic('${loot.id}');closeCrateResult()">Equip</button>`;
    } else {
        actions = `<button type="button" class="btn-save-final" onclick="closeCrateResult()">Nice!</button>`;
    }
    const decoClass = (rarity === "legendary" || rarity === "mythical") ? ` deco-${rarity}` : "";
    modal.innerHTML = `
        <div class="crate-result-card rarity-${rarity}${decoClass}" style="border-color:${color}">
            <div class="crate-result-deco" aria-hidden="true"></div>
            <div class="crate-result-rarity" style="color:${color}">${rarity.toUpperCase()}</div>
            <div class="crate-result-label">${loot.label}</div>
            <div class="crate-result-actions">${actions}
                <button type="button" class="btn-cancel" onclick="closeCrateResult()">Close</button>
            </div>
        </div>`;
    modal.classList.remove("hidden");
}

function closeCrateResult() {
    const modal = document.getElementById("crate-result-modal");
    if (modal) modal.classList.add("hidden");
}

function renderCrateHistory() {
    const ul = document.getElementById("crate-history");
    if (!ul) return;
    const hist = data.crateHistory || [];
    if (!hist.length) {
        ul.innerHTML = `<li class="theme-hint">No opens yet, earn keys by finishing tasks.</li>`;
        return;
    }
    ul.innerHTML = hist.slice(0, 15).map(h =>
        `<li><span style="color:${rarityColor(h.rarity)};font-weight:700">${h.rarity}</span>, ${h.label}</li>`
    ).join("");
}

function pruneBoosters() {
    ensureCrateData();
    if (data.activeBooster && data.activeBooster.expiresAt && Date.now() > data.activeBooster.expiresAt) {
        showToast("Your XP booster expired", "warn");
        data.activeBooster = null;
        saveData();
    }
}

function getActiveXpMultiplier() {
    pruneBoosters();
    if (data.activeBooster && data.activeBooster.expiresAt > Date.now()) {
        return Number(data.activeBooster.mult) || 1;
    }
    return 1;
}

function renderBoostersPage() {
    pruneBoosters();
    const active = document.getElementById("booster-active");
    const inv = document.getElementById("booster-inventory");
    if (active) {
        if (data.activeBooster && data.activeBooster.expiresAt > Date.now()) {
            const left = data.activeBooster.expiresAt - Date.now();
            const hrs = Math.ceil(left / 3600000);
            active.innerHTML = `<strong>${data.activeBooster.mult}× active</strong> · ~${hrs}h left (real time)`;
            active.classList.add("on");
        } else {
            active.textContent = "No booster active";
            active.classList.remove("on");
        }
    }
    if (!inv) return;
    const list = data.boosterInventory || [];
    if (!list.length) {
        inv.innerHTML = `<li class="theme-hint">No boosters, open crates for Rare / Legendary drops.</li>`;
        return;
    }
    inv.innerHTML = list.map(b => {
        const hrs = Math.round((b.durationMs || 0) / 3600000);
        return `<li class="booster-item">
            <div><strong>${b.mult}×</strong> · ${hrs}h duration<br><span class="theme-hint">${b.label || ""}</span></div>
            <button type="button" class="btn-primary btn-sm" onclick="activateBooster('${b.id}')">Use</button>
        </li>`;
    }).join("");
}

function activateBooster(id) {
    ensureCrateData();
    const idx = (data.boosterInventory || []).findIndex(b => b.id === id);
    if (idx < 0) return;
    const b = data.boosterInventory[idx];
    data.boosterInventory.splice(idx, 1);
    data.activeBooster = {
        mult: b.mult,
        label: b.label,
        expiresAt: Date.now() + (b.durationMs || 24 * 3600 * 1000)
    };
    saveData();
    renderBoostersPage();
    showToast(`${b.mult}× booster on for real-time duration`, "info");
}

function applyCrateTheme(id) {
    if (!isCrateUnlocked(id)) {
        showToast("Theme not unlocked", "warn");
        return;
    }
    if (typeof setThemeById === "function") {
        setThemeById(id);
        showToast("Theme applied", "info");
        return;
    }
    const t = CRATE_ONLY_THEMES.find(x => x.id === id);
    if (t) {
        data.themeId = id;
        data.theme = { color: t.color, hover: t.color, alpha: "rgba(0,0,0,0.25)" };
        if (typeof applySavedTheme === "function") applySavedTheme();
        else {
            document.documentElement.style.setProperty("--accent-color", t.color);
            if (t.gradient) document.body.style.background = t.gradient;
        }
        saveData();
        showToast("Theme applied", "info");
    }
}

function applyCrateChime(id) {
    if (!isCrateUnlocked(id)) return;
    data.preferredChime = id;
    saveData();
    if (typeof renderChimeSwatches === "function") renderChimeSwatches();
    showToast("Chime equipped", "info");
    try { playRewardSound(id, true); } catch (e) {}
}

function activateCrateCosmetic(id) {
    if (!isCrateUnlocked(id)) return;
    data.activeCosmetics = data.activeCosmetics || [];
    if (!data.activeCosmetics.includes(id)) data.activeCosmetics.push(id);
    saveData();
    document.body.classList.toggle("cos-stardust", data.activeCosmetics.includes("cosmetic_crate_trail"));
    document.body.classList.toggle("cos-particles", data.activeCosmetics.includes("cosmetic_particles"));
    document.body.classList.toggle("cos-glow", data.activeCosmetics.includes("cosmetic_glow"));
    document.body.classList.toggle("cos-streakfire", data.activeCosmetics.includes("cosmetic_streakfire"));
    if (typeof renderCosmeticsList === "function") renderCosmeticsList();
    showToast("Cosmetic equipped", "info");
}

(function patchThemeCrateGate() {
    const orig = typeof isThemeUnlocked === "function" ? isThemeUnlocked : null;
    if (!orig) return;
    window.isThemeUnlocked = function(theme) {
        if (theme && theme.crateOnly) return isCrateUnlocked(theme.id || theme.rewardId);
        if (theme && String(theme.id || "").startsWith("theme_crate_")) return isCrateUnlocked(theme.id);
        return orig.apply(this, arguments);
    };
})();

(function patchThemeSwatchesCrate() {
    const orig = typeof renderThemeSwatches === "function" ? renderThemeSwatches : null;
    if (!orig) return;
    window.renderThemeSwatches = function() {
        if (typeof THEME_CATALOG !== "undefined") {
            CRATE_ONLY_THEMES.forEach(t => {
                if (!THEME_CATALOG.find(x => x.id === t.id)) {
                    THEME_CATALOG.push({
                        id: t.id,
                        name: t.name,
                        color: t.color,
                        gradient: t.gradient,
                        crateOnly: true,
                        rewardId: t.id
                    });
                }
            });
        }
        orig.apply(this, arguments);
        setTimeout(() => {
            document.querySelectorAll(".theme-swatch").forEach(el => {
                const id = el.dataset.themeId || el.getAttribute("data-id");
                if (id && String(id).startsWith("theme_crate_") && !isCrateUnlocked(id)) {
                    el.classList.add("crate-locked");
                    el.title = "Locked, only unlockable from crates";
                }
            });
        }, 50);
    };
})();

setTimeout(() => {
    try { updateCrateKeysBadge(); pruneBoosters(); } catch (e) {}
}, 1500);

window.openCratesPage = openCratesPage;
window.closeCratesPage = closeCratesPage;
window.openBoostersPage = openBoostersPage;
window.closeBoostersPage = closeBoostersPage;
window.activateBooster = activateBooster;
window.closeCrateResult = closeCrateResult;
window.applyCrateTheme = applyCrateTheme;
window.applyCrateChime = applyCrateChime;
window.activateCrateCosmetic = activateCrateCosmetic;

const DEVICE_CONFIG_LS_KEY = "Momento_deviceConfig_v1";
const CHANGELOG_VERSION = "10.3.2";

const DEFAULT_DEVICE_CONFIG = {
    openedFirstTime: true,
    tutorialCompleted: false,
    tutorialStep: 0,
    showedCL6_2: false,
    showedCL7_0: false,
    showedCL8_0: false,
    showedCL8_1: false,
    showedCL9_0: false,
    showedCL10_0: false,
    showedCL10_1: false,
    showedCL10_1_1: false,
    showedCL10_2_0: false,
    changelogVersionShown: null
};

let _deviceConfig = null;
let _deviceConfigReady = false;

function sameOriginApiBase() {
    try {
        if (typeof location !== "undefined" && location.origin &&
            (location.protocol === "http:" || location.protocol === "https:")) {
            return location.origin;
        }
    } catch (e) {}
    return "";
}

function deviceConfigApiBase() {
    try {
        return sameOriginApiBase() || localStorage.getItem("MOMENTO_MUSIC_API") || "http://127.0.0.1:8787";
    } catch (e) {
        return "http://127.0.0.1:8787";
    }
}

async function loadDeviceConfig() {
    let cfg = null;
    try {
        const res = await fetch(deviceConfigApiBase() + "/api/device-config", { cache: "no-store" });
        if (res.ok) cfg = await res.json();
    } catch (e) {}
    if (!cfg) {
        try {
            cfg = JSON.parse(localStorage.getItem(DEVICE_CONFIG_LS_KEY) || "null");
        } catch (e) { cfg = null; }
    }
    _deviceConfig = Object.assign({}, DEFAULT_DEVICE_CONFIG, cfg && typeof cfg === "object" ? cfg : {});
    _deviceConfigReady = true;
    try {
        localStorage.setItem(DEVICE_CONFIG_LS_KEY, JSON.stringify(_deviceConfig));
    } catch (e) {}
    return _deviceConfig;
}

async function saveDeviceConfig(patch) {
    _deviceConfig = Object.assign({}, DEFAULT_DEVICE_CONFIG, _deviceConfig || {}, patch || {});
    try {
        localStorage.setItem(DEVICE_CONFIG_LS_KEY, JSON.stringify(_deviceConfig));
    } catch (e) {}
    try {
        await fetch(deviceConfigApiBase() + "/api/device-config", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(_deviceConfig)
        });
    } catch (e) {}
    return _deviceConfig;
}

const TUTORIAL_STEPS = [
    {
        target: "#day-tabs-container",
        title: "Your week in blocks",
        body: "This is the heart of Momento. Each day has its own list of time blocks — study, school, gym, sleep. Tap any day tab to jump between them.",
        action: "Tap any day tab",
        waitFor: { type: "click", selector: ".day-tab" }
    },
    {
        target: ".add-block-btn",
        title: "Add a time block",
        body: "Tap “+ Add Time Block” to create one, then give it a name and a start/end time. That is the whole planning loop. (Ctrl+Z removes the sample block again.)",
        action: "Tap + Add Time Block",
        waitFor: { type: "click", selector: ".add-block-btn" }
    },
    {
        target: "#xp-pill",
        title: "XP, ranks & streaks",
        body: "Check off a block on today and you earn XP. XP pushes your rank (Starter → Mythic) and keeps your daily streak alive.",
        action: "Tap the XP pill to open your progress",
        waitFor: { type: "click", selector: "#xp-pill" },
        closeTarget: "#progress-panel .close-btn",
        closeHole: "#progress-panel",
        closeTitle: "That's your progress & rewards",
        closeBody: "XP, rank, streak and the whole reward ladder live in here. Tap ✕ to close it.",
        closeAction: "Tap ✕ to close the progress panel"
    },
    {
        target: "#today-mode-btn",
        title: "Today Mode & Day Flex",
        body: "Today Mode shows your current block with Done, Snooze and Skip. Day Flex reshapes the rest of today when you fall behind.",
        action: "Tap Today Mode",
        waitFor: { type: "click", selector: "#today-mode-btn" },
        closeTarget: "#today-mode-btn",
        closeTitle: "Today Mode is on",
        closeBody: "It keeps a live bar for whatever you are doing right now. Tap Today Mode again to switch it back off.",
        closeAction: "Tap Today Mode again to turn it off"
    },
    {
        target: "#todo-quick-open",
        title: "To-dos that stick",
        body: "Blocks live on one day. To-dos stay until you finish them. Open the drawer, pick a due date, and tick them off for XP.",
        action: "Open the To-Dos drawer",
        waitFor: { type: "click", selector: "#todo-quick-open" },
        closeTarget: "#todo-drawer .close-btn",
        closeHole: "#todo-drawer",
        closeTitle: "That's the to-do drawer",
        closeBody: "Every panel opens and closes the same way. Tap ✕ to get back to your day.",
        closeAction: "Tap ✕ to close the drawer"
    },
    {
        target: "#calendar-btn",
        title: "Calendar & yearly events",
        body: "Exams, meetings, birthdays — anything that isn't a time block goes in the calendar. Yearly events repeat every year on their own.",
        action: "Open the calendar",
        waitFor: { type: "click", selector: "#calendar-btn" },
        closeTarget: "#calendar-page .btn-cancel",
        closeHole: "#calendar-page",
        closeTitle: "That's the full calendar",
        closeBody: "Add events, or a yearly event that repeats every year. Tap Close to go back to your day.",
        closeAction: "Tap Close to leave the calendar"
    },
    {
        target: "#music-quick-open",
        title: "Focus timer & music",
        body: "Run a focus timer with micro-steps while a track plays. The now-playing bar stays on top of every screen so your music follows you.",
        action: "Open Focus & Music",
        waitFor: { type: "click", selector: "#music-quick-open" },
        closeTarget: "#music-page .btn-cancel",
        closeHole: "#music-page",
        closeTitle: "Focus & Music",
        closeBody: "Search free tracks, add your own files, or just run the timer. Tap ✕ to go back.",
        closeAction: "Tap ✕ to close Focus & Music"
    },
    {
        target: "#ai-chat-toggle",
        title: "Your AI assistant",
        body: "Need a week built for you? Tap the 🤖 robot and ask. It can draft your whole week, open crates, run Day Flex, and control the app for you.",
        action: "Tap the 🤖 robot button",
        waitFor: { type: "click", selector: "#ai-chat-toggle" }
    },
    {
        target: "#chat-input",
        holeTarget: "#ai-chat-window",
        title: "Say hi to your AI",
        body: "Just talk to it. Type “hi”, or “build me a study week”. Turn on “Allow the AI to remember this chat” in Settings if you want it to recall earlier messages.",
        action: "Type a message in the chat",
        waitFor: { type: "input", selector: "#chat-input" }
    },
    {
        target: "#ai-chat-toggle",
        title: "Close the AI chat",
        body: "The chat stays tucked in the corner until you need it. Tap the robot again to put it away.",
        action: "Tap the 🤖 robot again to close the chat",
        waitFor: { type: "click", selector: "#ai-chat-toggle" }
    },
    {
        target: "#app-settings-btn",
        title: "Settings & the volume mixer",
        body: "The ⚙ gear opens Settings: AI routing, the volume mixer, personal API keys, themes, backups and more. Save after you change anything.",
        action: "Open the Settings panel",
        waitFor: { type: "click", selector: "#app-settings-btn" },
        closeTarget: "#app-settings-panel .app-settings-header .close-btn",
        closeHole: "#app-settings-panel",
        closeTitle: "That's Settings",
        closeBody: "Change anything you like, then hit Save. Tap ✕ to dismiss it.",
        closeAction: "Tap ✕ to close Settings"
    },
    {
        target: "#sidebar-toggle-btn",
        title: "Tools sidebar",
        body: "Presets, the week analyser, crates, boosters and the customiser all live in the Tools sidebar.",
        action: "Open the Tools sidebar",
        waitFor: { type: "click", selector: "#sidebar-toggle-btn" },
        closeTarget: "#sidebar-toggle-btn",
        closeHole: "#preset-sidebar",
        closeHoleExtra: "#sidebar-toggle-btn",
        closeTitle: "That's the Tools sidebar",
        closeBody: "Save a week as a preset here, analyse your week, or open crates. Tap ‹ again to tuck it away.",
        closeAction: "Tap ‹ to close the sidebar"
    },
    {
        target: null,
        title: "You're ready!",
        body: "Plan the week, check off blocks, earn XP, and open crates when you have keys. Type “help” in the AI chat for the full command list. Happy planning!",
        action: null,
        waitFor: null
    }
];

const CHANGELOG_6_2 = [
    "Discord sign-in alongside Google and local accounts",
    "Richer AI chatbot with a large NLP corpus for natural conversation",
    "Chat replies stay helpful and gently steer back to Momento"
];

const CHANGELOG_7_0 = [
    "AI week builder: lock fixed classes and sports, then auto-fill the rest",
    "Live week preview with Accept, Request changes, and Cancel",
    "Account personalisation quiz (synced) for smarter schedules",
    "Week edit mode that applies your changes without duplicating blocks",
    "Animated tutorial steps",
    "Bug fixes for first-check XP sound, day locks, and theme contrast"
];

const CHANGELOG_8_0 = [
    "Personal AI: plug in your own key (e.g. Groq) for chat and week planning",
    "Settings gear: online/offline AI routing, personal model, run in background",
    "Full-screen AI chat with markdown replies",
    "Chat can open crates, todos, calendar, themes, settings, and more",
    "Week Accept keeps your XP; rate-limit friendly AI calls",
    "Quick Add for… on todos (today, tomorrow, next week…)",
    "XP boosters: duration by crate tier, multiplier free-rolls with luck",
    "Desktop system tray with app icon when run in background"
];

const CHANGELOG_8_1 = [
    "Clock types (rank): Plain, Page-turner, Digital, Analog, Stacked, Orbit Ring, Chronograph",
    "Crate clocks: Celestial, Crystal, Ember, Void Gate, Aurora Arc",
    "Bigger clock faces; 12h/24h format in Settings (synced with account)",
    "Week analyser detects overnight sleep gaps; AI regenerate to match intent",
    "Search music BETA note; clearer Online website + GitHub footer links",
    "System tray on startup, open-at-login option, volume mixer, editable system prompt"
];

const CHANGELOG_9_0 = [
    "Day Flex: reshape the rest of today around remaining blocks (anchors like school stay fixed)",
    "Voice control: mic → silent Momento AI → actions + spoken reply",
    "Whisper transcription when a personal API key is set (works in Electron)",
    "Voice / TTS volume in the volume mixer; smoother system speech",
    "Now-playing bar no longer draggable; stays put while you work"
];

const CHANGELOG_9_1_1 = [
    "Vercel web deploy no longer tries to build the Windows installer",
    "Installer updates overwrite the same Momento (fixed NSIS identity)",
    "Safer auto-update after cancelling a download",
    "v9.1.0: general bug fixes"
];

const CHANGELOG_9_2_0 = [
    "Resolved an error regarding offline mode",
    "Changed how the in-app settings are saved"
];

const CHANGELOG_9_2_1 = [
    "Version watermark (auto from package.json / desktop version)",
    "Smaller XP pill on mobile",
    "Cleaner repo layout (src, electron, server, data, docs)",
    "Changelog shower for v9.2.1"
];

const CHANGELOG_9_2_2 = [
    "Old man mode, hide all gamification (XP UI, crates, customiser, reward popups); progress still saved",
    "Version watermark moved so it no longer sits under the settings gear",
    "Changelog shower for v9.2.2"
];

const CHANGELOG_9_3_0 = [
    "Week apply only claws XP from today, other weekdays keep past progress",
    "Anti-dupe claim ledger for crate keys only: re-applying a week cannot re-roll keys for already-claimed blocks that day",
    "If a full day was already key-claimed, extra blocks on re-apply still grant no keys (XP still works; silent)"
];

const CHANGELOG_9_4_2 = [
    "Deleting a completed block only revokes its XP when the block is from today",
    "Delete toast now shows the actual XP revoked instead of 0",
    "XP is recorded with the day it was earned, so revocation uses the real calendar date"
];

const CHANGELOG_10_3_2 = [
    "Focus minutes now count toward your focus quests while the timer runs, not only when you pause",
    "Shuffle button next to Repeat in your library. Repeat now only loops back to the first track at the end of the list",
    "Account switcher in the profile menu: merge your local data into an online account, or your online data into a local account (create one if you need to)",
    "Local accounts you have used on this device are remembered for merging",
    "Your recurring routine now saves and reloads correctly",
    "Accounts are protected: if the accounts file can't be read, saves pause and a copy is kept instead of overwriting anything",
    "Sessions expire after 30 days, and session tokens are no longer stored in plain text",
    "The local server only accepts connections from this computer, and only the app's own files are served",
    "Larger saves are allowed (up to 20 MB)",
    "Security: Content Security Policy added, and task names are escaped before display",
    "Release builds no longer delete an existing release when a tag is re-run",
    "Bug fixes and stability improvements"
];

const CHANGELOG_10_3_1 = [
    "Google and other sign-ins stay inside the Momento window and return you signed in, instead of landing on the website",
    "Links to the website, GitHub and other pages open in your browser",
    "Bug fixes and stability improvements"
];

const CHANGELOG_10_3_0 = [
    "Momento is now a Tauri app: a lighter Windows installer, built on a Rust shell instead of Electron",
    "The local server runs as a bundled sidecar, so accounts, cloud sync, music, the AI planner and offline sync all work as before",
    "Tray icon, run in background, open at login and single-instance support rebuilt for Tauri",
    "Backups (create, restore and delete) work in the desktop app, in the same folder and file format as before",
    "Auto-updates are paused in this release while the Tauri updater is set up; check GitHub for new versions",
    "Block focus sessions use the time left in the block, then end with a break (2 minutes for short blocks, 5 for longer)",
    "Gap-filling: suggested blocks for free time today, drawn from your usual tasks and fitted around calendar events",
    "Week Review insights: blocks completed against last week, time per category, and your most productive hours",
    "Cloud sync no longer stalls or resets data; saves time out cleanly and retry",
    "Quests: the daily roll can't get stuck empty, Show up counts, quest stats show every type you have seen, and claims pay the XP the card shows",
    "The changelog now shows after an update for guests as well as signed-in accounts",
    "Bug fixes and stability improvements"
];

const CHANGELOG_10_2_0 = [
    "Focus timer lengths: click the timer to pick 17/3 (Quick sprint), 25/5 (Classic) or 50/10 (Deep work) - the two extra modes unlock through the rank rewards",
    "Fixed the Focus+ rank reward, which promised extra timer lengths but never actually did anything",
    "Ten new multi-hue themes (Vaporwave, Cyberpunk, Solar, Lagoon, Molten, Borealis, Inferno, Arctic, Solstice, Prism) - each carries its own four-colour palette instead of being another shade of one colour",
    "Themes can now define their own extra hues, so the futuristic UI really uses multiple colours instead of hue rotations",
    "New Celestial rank tier (10 levels) so the best themes have a home - levels 1 to 50 keep their old numbers",
    "Better themes now unlock at higher tiers",
    "Bug fixes and stability improvements"
];

const CHANGELOG_10_1_1 = [
    "Repeat button in Your library: the local track list loops back to the first track instead of stopping",
    "Focus timer no longer jumps into a break after a long absence - a session that ran out while you were away now ends cleanly",
    "Quest tracker is now truly all-time: quests that run out without being claimed count as missed instead of vanishing, and new quests are no longer handed out multiple times a day or mid-week",
    "Focus stats: a day with 0 minutes now shows no bar at all instead of looking as tall as a 30 minute day",
    "AI system prompt: the Reset to default button now really gives you the default, and the prompt explains how the app is laid out (time blocks live in the week planner, the calendar is for events, and so on)",
    "Weekly review remade: it now covers the last 7 days ending today, leaves out days that have not happened yet, can show several best and several worst days, and no longer compares against older weeks",
    "Bug fixes and stability improvements"
];

const CHANGELOG_10_1_0 = [
    "New and improved walk-through tutorial: a spotlight tour that walks you through the real app, dims everything else, highlights the exact button to press, and waits for you to actually do it before moving on",
    "Added draggable now-playing bar: pick it up and drop it anywhere on screen (it remembers where you put it)",
    "Volume mixer works properly now: sliders apply live as you drag them, music and voice can go past 100% (up to 500%), and the now-playing slider respects the mixer setting",
    "No more cloud-sync error spam: saves are bundled together instead of flooding the database, and a busy server retries quietly in the background instead of throwing an error toast every few seconds",
    "AI chat memory reliably forgets: closing the app or the tab always wipes the conversation memory, so the assistant starts fresh every time",
    "Quest progress saves properly: quest state is written and restored correctly, so completed quests no longer disappear",
    "Tools sidebar behaves: it no longer slides open on its own, and it stays put while you use its dropdowns",
    "Changelog shower now actually appears (after you sign in, never over the sign-in screen)",
    "Bug fixes and stability improvements"
];

const CHANGELOG_10_0_0 = [
    "Complete visual overhaul: emojis replaced with Google Material Symbols icons, redesigned UI throughout",
    "Redesigned to-dos, focus timer, and settings pages",
    "Added undo feature (Ctrl+Z) for destructive actions",
    "Added AI memory feature (personal AI remembers your chat within a session)",
    "Added weekly recurring preset mode (auto-applies your preset each new week)",
    "Bug fixes and stability improvements"
];

const CHANGELOG_9_4_1 = [
    "Data restore points in Settings, per account, under Momento/backup",
    "Completed blocks stay checked; applying a week no longer removes XP",
    "Focus timer keeps running when you leave the page, minimize, or tray",
    "Quest XP scales with rank; dailies/weeklies only refresh at period end",
    "Premium themes moved later in the reward chain",
    "Safer login: empty cloud data cannot wipe your progress"
];

const CHANGELOG_9_4_0 = [
    "Today Mode: live current block with Done, Snooze 10m, Skip, and focus lock",
    "Recovery plan when you fall behind on flexible blocks (one-tap apply)",
    "End-of-day recap with what you protected and what slipped",
    "Single-instance app: second launch opens the running Momento instead of a stuck login",
    "Themes apply to footer links, mic, Day Flex, and update card"
];

const CHANGELOG_9_3_1 = [
    "To-dos due today or tomorrow can no longer be deleted (finish them for XP)",
    "Half XP for one-day-late to-dos works reliably again",
    "Week builder and crate UI feel cleaner while the AI is thinking",
    "Smarter week planning with your personal AI model when enabled"
];

let _tutorialIndex = 0;
let _tutorialWaitForResolved = false;
let _tutorialInteractionHandler = null;
let _tutorialPhase = "action";
let _tutorialScrollLocked = false;
let _tutorialWheelHandler = null;
let _tutorialTouchHandler = null;
let _tutorialKeyHandler = null;
let _tutorialScrollHandler = null;
let _tutorialScrollEndTimer = 0;

function isTutorialActive() {
    const el = document.getElementById("tutorial-overlay");
    return !!(el && !el.classList.contains("hidden"));
}

function getTutorialView(step) {
    if (_tutorialPhase === "done") {
        return {
            target: null,
            holeTarget: null,
            title: "✓ " + (step.closeTitle || step.title),
            body: "Nicely done. Hit Next to keep going.",
            action: null,
            waitFor: null
        };
    }
    if (_tutorialPhase === "close" && step.closeTarget) {
        return {
            target: step.closeTarget,
            holeTarget: step.closeHole || step.closeTarget,
            holeExtra: step.closeHoleExtra || null,
            title: step.closeTitle || step.title,
            body: step.closeBody || step.body,
            action: step.closeAction || "Close it",
            waitFor: { type: "click", selector: step.closeTarget }
        };
    }
    return {
        target: step.target,
        holeTarget: step.holeTarget || step.target,
        holeExtra: step.holeExtra || null,
        title: step.title,
        body: step.body,
        action: step.action,
        waitFor: step.waitFor
    };
}

function renderTutorialStep() {
    const step = TUTORIAL_STEPS[_tutorialIndex] || TUTORIAL_STEPS[0];
    const view = getTutorialView(step);
    const title = document.getElementById("tutorial-title");
    const body = document.getElementById("tutorial-body");
    const action = document.getElementById("tutorial-action");
    const counter = document.getElementById("tutorial-counter");
    const prog = document.getElementById("tutorial-progress");
    const prev = document.getElementById("tutorial-prev-btn");
    const next = document.getElementById("tutorial-next-btn");
    if (title) title.textContent = view.title;
    if (body) body.textContent = view.body;
    if (action) {
        action.textContent = view.action || "";
        action.style.display = view.action ? "inline-flex" : "none";
    }
    if (counter) counter.textContent = (_tutorialIndex + 1) + " / " + TUTORIAL_STEPS.length;
    if (prog) {
        prog.innerHTML = TUTORIAL_STEPS.map((_, i) =>
            '<span class="tutorial-dot ' + (i === _tutorialIndex ? "on" : "") + '"></span>'
        ).join("");
    }
    if (prev) prev.disabled = _tutorialIndex <= 0;

    positionTutorialSpotlight(view);

    if (_tutorialInteractionHandler) {
        document.removeEventListener(_tutorialInteractionHandler.type, _tutorialInteractionHandler.handler, true);
        _tutorialInteractionHandler = null;
    }
    _tutorialWaitForResolved = !view.waitFor;
    if (view.waitFor) {
        setupTutorialWaitFor(view, step, 0);
    }
    updateTutorialNextButton();
}

function positionTutorialSpotlight(view, attempt, skipScroll) {
    const spotlight = document.getElementById("tutorial-spotlight");
    const ring = document.getElementById("tutorial-ring");
    const card = document.getElementById("tutorial-card");
    const overlay = document.getElementById("tutorial-overlay");
    const step = view || {};
    const targetEl = step.target ? document.querySelector(step.target) : null;

    document.querySelectorAll(".tutorial-barrier").forEach(b => b.remove());
    document.querySelectorAll(".tutorial-target").forEach(t => t.classList.remove("tutorial-target"));

    const hideSpot = function () {
        if (spotlight) spotlight.style.display = "none";
        if (ring) ring.style.display = "none";
    };

    const centerCard = function () {
        if (card) {
            card.style.left = "50%";
            card.style.top = "50%";
            card.style.transform = "translate(-50%, -50%)";
            card.style.width = "min(400px, 88vw)";
        }
    };

    if (step.target && !targetEl) {
        if ((attempt || 0) < 25) {
            setTimeout(function () { positionTutorialSpotlight(view, (attempt || 0) + 1); }, 120);
            return;
        }
        hideSpot();
        centerCard();
        return;
    }

    if (!targetEl) {
        hideSpot();
        centerCard();
        return;
    }

    targetEl.classList.add("tutorial-target");
    if (!skipScroll) scrollTutorialTargetIntoView(targetEl);

    const rect = targetEl.getBoundingClientRect();
    if (!rect.width || !rect.height) {
        targetEl.classList.remove("tutorial-target");
        if (step.target && (attempt || 0) < 25) {
            setTimeout(function () { positionTutorialSpotlight(view, (attempt || 0) + 1); }, 120);
            return;
        }
        hideSpot();
        centerCard();
        return;
    }

    const vw = window.innerWidth;
    const vh = window.innerHeight;

    let holeEl = step.holeTarget ? document.querySelector(step.holeTarget) : null;
    if (holeEl && holeEl !== targetEl) {
        const hr = holeEl.getBoundingClientRect();
        if (!hr.width || !hr.height) holeEl = null;
    } else {
        holeEl = null;
    }

    let hRect = holeEl ? holeEl.getBoundingClientRect() : rect;
    if (step.holeExtra) {
        const ex = document.querySelector(step.holeExtra);
        if (ex) {
            const er = ex.getBoundingClientRect();
            if (er.width && er.height) {
                const left = Math.min(hRect.left, er.left);
                const top = Math.min(hRect.top, er.top);
                const right = Math.max(hRect.right, er.right);
                const bottom = Math.max(hRect.bottom, er.bottom);
                hRect = { left: left, top: top, right: right, bottom: bottom,
                          width: right - left, height: bottom - top };
            }
        }
    }

    const pad = holeEl ? 6 : 14;
    const w = Math.min(hRect.width + pad * 2, vw);
    const h = Math.min(hRect.height + pad * 2, vh);
    const l = Math.max(0, hRect.left - pad);
    const t = Math.max(0, hRect.top - pad);

    if (spotlight) {
        spotlight.style.display = "block";
        spotlight.style.left = l + "px";
        spotlight.style.top = t + "px";
        spotlight.style.width = w + "px";
        spotlight.style.height = h + "px";
        spotlight.style.borderRadius = (holeEl ? 18 : Math.min(14, Math.max(8, rect.height / 3))) + "px";
    }
    if (ring) {
        ring.style.display = "block";
        ring.style.left = (rect.left - 3) + "px";
        ring.style.top = (rect.top - 3) + "px";
        ring.style.width = (rect.width + 6) + "px";
        ring.style.height = (rect.height + 6) + "px";
        ring.style.borderRadius = Math.min(10, Math.max(6, rect.height / 3)) + "px";
    }

    const barrierSpecs = [
        { left: 0, top: 0, width: vw, height: Math.max(0, t) },
        { left: 0, top: t + h, width: vw, height: Math.max(0, vh - t - h) },
        { left: 0, top: t, width: Math.max(0, l), height: h },
        { left: l + w, top: t, width: Math.max(0, vw - l - w), height: h }
    ];
    barrierSpecs.forEach(function (b) {
        if (b.width <= 0 || b.height <= 0) return;
        const div = document.createElement("div");
        div.className = "tutorial-barrier";
        div.style.left = b.left + "px";
        div.style.top = b.top + "px";
        div.style.width = b.width + "px";
        div.style.height = b.height + "px";
        overlay.appendChild(div);
    });

    const cardW = card.offsetWidth || 340;
    const cardH = card.offsetHeight || 280;
    const gap = 14;
    const margin = 16;

    const clears = function (x, y) {
        const fits = x >= -1 && y >= -1 && x + cardW <= vw + 1 && y + cardH <= vh + 1;
        const outside = (x + cardW < rect.left - 6) || (x > rect.right + 6) ||
                        (y + cardH < rect.top - 6) || (y > rect.bottom + 6);
        return fits && outside;
    };

    const spots = [
        { x: (vw - cardW) / 2, y: vh - cardH - margin },
        { x: margin, y: vh - cardH - margin },
        { x: vw - cardW - margin, y: vh - cardH - margin },
        { x: (vw - cardW) / 2, y: margin },
        { x: margin, y: margin },
        { x: vw - cardW - margin, y: margin },
        { x: rect.left + rect.width / 2 - cardW / 2, y: rect.top - cardH - gap },
        { x: rect.left + rect.width / 2 - cardW / 2, y: rect.bottom + gap }
    ];

    let cardLeft = (vw - cardW) / 2;
    let cardTop = vh - cardH - margin;
    for (let i = 0; i < spots.length; i++) {
        const s = spots[i];
        const x = Math.max(margin, Math.min(s.x, vw - cardW - margin));
        const y = Math.max(margin, Math.min(s.y, vh - cardH - margin));
        if (clears(x, y)) { cardLeft = x; cardTop = y; break; }
    }

    card.style.left = cardLeft + "px";
    card.style.top = cardTop + "px";
    card.style.transform = "none";
    card.style.width = "min(340px, 90vw)";
}

function setupTutorialWaitFor(view, step, attempt) {
    const handler = function (e) {
        const t = e.target;
        if (!t || typeof t.closest !== "function") return;
        if (!t.closest(view.waitFor.selector)) return;
        _tutorialWaitForResolved = true;
        updateTutorialNextButton();
        document.removeEventListener(view.waitFor.type, handler, true);
        if (_tutorialInteractionHandler && _tutorialInteractionHandler.handler === handler) {
            _tutorialInteractionHandler = null;
        }
        if (_tutorialPhase === "action" && step.closeTarget) {
            _tutorialPhase = "close";
            setTimeout(function () { renderTutorialStep(); }, 260);
        } else {
            _tutorialPhase = "done";
            setTimeout(function () { renderTutorialStep(); }, 120);
        }
    };

    _tutorialInteractionHandler = { type: view.waitFor.type, handler: handler };
    document.addEventListener(view.waitFor.type, handler, true);
}

function scrollTutorialTargetIntoView(targetEl) {
    try {
        const r = targetEl.getBoundingClientRect();
        const vh = window.innerHeight;
        const vw = window.innerWidth;
        const off = r.top < 8 || r.left < 8 || r.bottom > vh - 8 || r.right > vw - 8;
        if (!off) return false;
        const cy = r.top + r.height / 2;
        let el = targetEl.parentElement;
        while (el && el !== document.body && el !== document.documentElement) {
            const st = window.getComputedStyle(el);
            if (/(auto|scroll|overlay)/.test(st.overflowY) && el.scrollHeight > el.clientHeight + 4) {
                const er = el.getBoundingClientRect();
                const to = el.scrollTop + (cy - (er.top + el.clientHeight / 2));
                try { el.scrollTo({ top: to, behavior: "smooth" }); }
                catch (e2) { el.scrollTop = to; }
                return true;
            }
            el = el.parentElement;
        }
        try { window.scrollTo({ top: window.scrollY + (cy - vh / 2), behavior: "smooth" }); }
        catch (e2) { window.scrollBy(0, cy - vh / 2); }
        return true;
    } catch (e) { return false; }
}

function lockTutorialScroll() {
    if (_tutorialScrollLocked) return;
    _tutorialScrollLocked = true;
    try {
        document.documentElement.classList.add("tutorial-lock");
        document.body.classList.add("tutorial-lock");
    } catch (e) {}

    _tutorialWheelHandler = function (e) {
        if (!isTutorialActive()) return;
        const card = document.getElementById("tutorial-card");
        if (card && card.contains(e.target)) return;
        if (e.ctrlKey) return;
        e.preventDefault();
    };
    _tutorialTouchHandler = function (e) {
        if (!isTutorialActive()) return;
        const card = document.getElementById("tutorial-card");
        if (card && card.contains(e.target)) return;
        e.preventDefault();
    };
    _tutorialKeyHandler = function (e) {
        if (!isTutorialActive()) return;
        const ae = document.activeElement;
        const tag = ae && ae.tagName;
        if (tag === "INPUT" || tag === "TEXTAREA" || (ae && ae.isContentEditable)) return;
        if (["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown", "PageUp", "PageDown", "Home", "End"].indexOf(e.key) >= 0) {
            e.preventDefault();
        }
    };
    _tutorialScrollHandler = function () {
        if (!isTutorialActive()) return;
        try {
            const overlay = document.getElementById("tutorial-overlay");
            if (overlay) overlay.classList.add("tutorial-instant");
            positionTutorialSpotlight(getTutorialView(TUTORIAL_STEPS[_tutorialIndex] || {}), 0, true);
            clearTimeout(_tutorialScrollEndTimer);
            _tutorialScrollEndTimer = setTimeout(function () {
                try {
                    const ov = document.getElementById("tutorial-overlay");
                    if (ov) ov.classList.remove("tutorial-instant");
                } catch (e) {}
            }, 140);
        } catch (e) {}
    };
    document.addEventListener("wheel", _tutorialWheelHandler, { passive: false });
    document.addEventListener("touchmove", _tutorialTouchHandler, { passive: false });
    document.addEventListener("keydown", _tutorialKeyHandler, { capture: true });
    document.addEventListener("scroll", _tutorialScrollHandler, { capture: true, passive: true });
}

function unlockTutorialScroll() {
    if (!_tutorialScrollLocked) return;
    _tutorialScrollLocked = false;
    try {
        document.documentElement.classList.remove("tutorial-lock");
        document.body.classList.remove("tutorial-lock");
    } catch (e) {}
    if (_tutorialWheelHandler) document.removeEventListener("wheel", _tutorialWheelHandler);
    if (_tutorialTouchHandler) document.removeEventListener("touchmove", _tutorialTouchHandler);
    if (_tutorialKeyHandler) document.removeEventListener("keydown", _tutorialKeyHandler, { capture: true });
    if (_tutorialScrollHandler) document.removeEventListener("scroll", _tutorialScrollHandler, { capture: true });
    _tutorialWheelHandler = null;
    _tutorialTouchHandler = null;
    _tutorialKeyHandler = null;
    _tutorialScrollHandler = null;
    clearTimeout(_tutorialScrollEndTimer);
}

function updateTutorialNextButton() {
    const next = document.getElementById("tutorial-next-btn");
    if (!next) return;
    const step = TUTORIAL_STEPS[_tutorialIndex];
    const view = getTutorialView(step);
    if (view.waitFor && !_tutorialWaitForResolved) {
        next.disabled = true;
        next.textContent = "Do this first →";
    } else {
        next.disabled = false;
        next.textContent = _tutorialIndex >= TUTORIAL_STEPS.length - 1 ? "Finish" : "Next";
    }
}

function startTutorialWalkthrough() {
    try {
        const panel = document.getElementById("app-settings-panel");
        if (panel && panel.classList.contains("show")) toggleAppSettings(false, true);
    } catch (e) {}
    try {
        const ai = document.getElementById("ai-chat-window");
        if (ai && !ai.classList.contains("chat-hidden")) toggleChatWindow(false);
    } catch (e) {}
    whenAppReady(function () {
        openTutorial(0, !isTutorialActive());
    });
}

function openTutorial(startStep, force) {
    const idx = Math.max(0, Math.min(TUTORIAL_STEPS.length - 1, Number(startStep) || 0));
    const el = document.getElementById("tutorial-overlay");
    if (!el) return;
    const alreadyOpen = !el.classList.contains("hidden");
    if (alreadyOpen && !force) return;
    try {
        const cl = document.getElementById("changelog-overlay");
        if (cl && !cl.classList.contains("hidden")) {
            cl.classList.add("hidden");
            cl.setAttribute("aria-hidden", "true");
        }
    } catch (e) {}
    _tutorialPhase = "action";
    _tutorialIndex = idx;
    el.classList.remove("hidden");
    el.setAttribute("aria-hidden", "false");
    lockTutorialScroll();
    renderTutorialStep();
}

async function closeTutorial(completed) {
    const el = document.getElementById("tutorial-overlay");
    if (el) {
        el.classList.add("hidden");
        el.setAttribute("aria-hidden", "true");
    }
    unlockTutorialScroll();
    document.querySelectorAll(".tutorial-barrier").forEach(b => b.remove());
    document.querySelectorAll(".tutorial-target").forEach(t => t.classList.remove("tutorial-target"));
    if (_tutorialInteractionHandler) {
        document.removeEventListener(_tutorialInteractionHandler.type, _tutorialInteractionHandler.handler, true);
        _tutorialInteractionHandler = null;
    }
    await saveDeviceConfig({
        openedFirstTime: false,
        tutorialCompleted: !!completed,
        tutorialStep: completed ? TUTORIAL_STEPS.length : _tutorialIndex
    });
    
    try {
        const cfg = _deviceConfig || {};
        const isSignedIn = typeof currentUser !== "undefined" && currentUser;
        if (String(cfg.changelogVersionShown || "") !== String(CHANGELOG_VERSION)) {
            openChangelog();
        } else {
            setTimeout(() => { try { maybeShowPersonalization(); } catch (e) {} }, 400);
        }
    } catch (e) {}
}

function openChangelog() {
    if (typeof isTutorialActive === "function" && isTutorialActive()) return;
    const el = document.getElementById("changelog-overlay");
    const body = document.getElementById("changelog-body");
    const title = document.getElementById("changelog-title");
    if (title) title.textContent = "Momento " + CHANGELOG_VERSION;
    if (body) {
        const cl = [
            typeof CHANGELOG_10_3_2 !== "undefined" ? CHANGELOG_10_3_2 : null,
            typeof CHANGELOG_10_3_1 !== "undefined" ? CHANGELOG_10_3_1 : null,
            typeof CHANGELOG_10_3_0 !== "undefined" ? CHANGELOG_10_3_0 : null,
            typeof CHANGELOG_10_2_0 !== "undefined" ? CHANGELOG_10_2_0 : null,
            typeof CHANGELOG_10_1_1 !== "undefined" ? CHANGELOG_10_1_1 : null,
            typeof CHANGELOG_10_1_0 !== "undefined" ? CHANGELOG_10_1_0 : null,
            typeof CHANGELOG_10_0_0 !== "undefined" ? CHANGELOG_10_0_0 : null,
            typeof CHANGELOG_9_4_2 !== "undefined" ? CHANGELOG_9_4_2 : null,
            typeof CHANGELOG_9_4_1 !== "undefined" ? CHANGELOG_9_4_1 : null,
            typeof CHANGELOG_9_4_0 !== "undefined" ? CHANGELOG_9_4_0 : null,
            typeof CHANGELOG_9_3_1 !== "undefined" ? CHANGELOG_9_3_1 : null,
            typeof CHANGELOG_9_3_0 !== "undefined" ? CHANGELOG_9_3_0 : null,
            typeof CHANGELOG_9_2_2 !== "undefined" ? CHANGELOG_9_2_2 : null,
            typeof CHANGELOG_9_2_1 !== "undefined" ? CHANGELOG_9_2_1 : null,
            typeof CHANGELOG_9_2_0 !== "undefined" ? CHANGELOG_9_2_0 : null,
            typeof CHANGELOG_9_1_1 !== "undefined" ? CHANGELOG_9_1_1 : null,
            typeof CHANGELOG_9_0 !== "undefined" ? CHANGELOG_9_0 : null,
            typeof CHANGELOG_8_1 !== "undefined" ? CHANGELOG_8_1 : null,
            CHANGELOG_8_0
        ].find(list => Array.isArray(list));
        body.innerHTML = "<ul>" + cl.map(x => `<li>${x}</li>`).join("") + "</ul>";
    }
    if (el) {
        el.classList.remove("hidden");
        el.setAttribute("aria-hidden", "false");
    }
}

async function closeChangelog() {
    const el = document.getElementById("changelog-overlay");
    if (el) {
        el.classList.add("hidden");
        el.setAttribute("aria-hidden", "true");
    }
    const patch = {
        showedCL6_2: true,
        showedCL6_2_0: true,
        showedCL7_0: true,
        showedCL8_0: true,
        showedCL8_1: true,
        showedCL9_4_2: true,
        showedCL10_0: true,
        showedCL10_1: true,
        showedCL10_1_1: true,
        showedCL10_2_0: true,
        changelogVersionShown: CHANGELOG_VERSION
    };
    await saveDeviceConfig(patch);
    setTimeout(() => { try { maybeShowPersonalization(); } catch (e) {} }, 400);
}

function ensurePersonalizationShape() {
    if (!data || typeof data !== "object") return;
    if (!data.personalization || typeof data.personalization !== "object") {
        
        let localStatus = null;
        try { localStatus = localStorage.getItem("MOMENTO_PERSONALIZATION_STATUS"); } catch (e) {}
        data.personalization = {
            status: (localStatus === "completed" || localStatus === "declined") ? localStatus : "pending",
            version: 1,
            answers: {}
        };
    }
    if (!data.personalization.answers || typeof data.personalization.answers !== "object") {
        data.personalization.answers = {};
    }
    if (!data.personalization.status) {
        let localStatus = null;
        try { localStatus = localStorage.getItem("MOMENTO_PERSONALIZATION_STATUS"); } catch (e) {}
        data.personalization.status = (localStatus === "completed" || localStatus === "declined") ? localStatus : "pending";
    }
}

const PERSONALIZE_QUESTIONS = [
    {
        id: "role",
        q: "What best describes you right now?",
        options: [
            { v: "student", l: "Student / school or college" },
            { v: "work", l: "Working / job focused" },
            { v: "both", l: "Both school and work" },
            { v: "other", l: "Something else" }
        ]
    },
    {
        id: "wake",
        q: "When do you usually wake up on weekdays?",
        options: [
            { v: "early", l: "Before 6:30" },
            { v: "normal", l: "6:30 - 8:00" },
            { v: "late", l: "After 8:00" }
        ]
    },
    {
        id: "sleep",
        q: "When do you usually go to sleep?",
        options: [
            { v: "early", l: "Before 10:00 pm" },
            { v: "normal", l: "10:00 - 11:30 pm" },
            { v: "late", l: "After 11:30 pm" }
        ]
    },
    {
        id: "games",
        q: "Do you like playing video games?",
        options: [
            { v: "often", l: "Yes, often" },
            { v: "sometimes", l: "Sometimes" },
            { v: "rarely", l: "Rarely / no" }
        ],
        text: {
            id: "favorite_games",
            label: "Favorite game(s)?",
            placeholder: "e.g. Minecraft, Valorant, Zelda",
            showIf: ["often", "sometimes"]
        }
    },
    {
        id: "naps",
        q: "Do you take naps during the day?",
        options: [
            { v: "yes", l: "Yes, I like naps" },
            { v: "sometimes", l: "Sometimes" },
            { v: "no", l: "No" }
        ]
    },
    {
        id: "exercise",
        q: "How often do you exercise or play sports?",
        options: [
            { v: "often", l: "Several times a week" },
            { v: "sometimes", l: "Once in a while" },
            { v: "rarely", l: "Rarely" }
        ],
        text: {
            id: "favorite_sports",
            label: "Sport or activity?",
            placeholder: "e.g. Football, gym, running",
            showIf: ["often", "sometimes"]
        }
    },
    {
        id: "study_style",
        q: "How do you prefer to study or work?",
        options: [
            { v: "deep", l: "Long deep focus blocks" },
            { v: "mixed", l: "Mix of focus and short breaks" },
            { v: "short", l: "Short varied tasks" }
        ]
    },
    {
        id: "chrono",
        q: "Are you more of a morning person or a night owl?",
        options: [
            { v: "morning", l: "Morning person" },
            { v: "night", l: "Night owl" },
            { v: "flexible", l: "Flexible / depends" }
        ]
    },
    {
        id: "meals",
        q: "Do you usually cook or prepare your own meals?",
        options: [
            { v: "yes", l: "Yes, often" },
            { v: "sometimes", l: "Sometimes" },
            { v: "no", l: "Mostly someone else / takeout" }
        ]
    },
    {
        id: "social",
        q: "How social are your typical evenings?",
        options: [
            { v: "out", l: "Often out with people" },
            { v: "home", l: "Quiet at home" },
            { v: "mixed", l: "Mix of both" }
        ]
    },
    {
        id: "weekends",
        q: "Should weekends look different from weekdays?",
        options: [
            { v: "yes", l: "Yes, much lighter / different" },
            { v: "similar", l: "Similar structure is fine" },
            { v: "busier", l: "Weekends are often busier" }
        ]
    },
    {
        id: "side",
        q: "Do you work on side projects, coding, or creative hobbies?",
        options: [
            { v: "yes", l: "Yes, regularly" },
            { v: "sometimes", l: "Sometimes" },
            { v: "no", l: "Not really" }
        ],
        text: {
            id: "side_detail",
            label: "What kind of project or hobby?",
            placeholder: "e.g. coding apps, music, art",
            showIf: ["yes", "sometimes"]
        }
    },
    {
        id: "commute",
        q: "Do you have a regular commute?",
        options: [
            { v: "long", l: "Yes, 30+ minutes" },
            { v: "short", l: "Short / under 30 minutes" },
            { v: "none", l: "No commute / remote" }
        ]
    },
    {
        id: "focus_music",
        q: "Do you like music or ambient sound while focusing?",
        options: [
            { v: "yes", l: "Yes" },
            { v: "no", l: "Prefer silence" },
            { v: "sometimes", l: "Sometimes" }
        ]
    },
    {
        id: "intensity",
        q: "How packed should a default day feel?",
        options: [
            { v: "light", l: "Light, plenty of free time" },
            { v: "balanced", l: "Balanced" },
            { v: "packed", l: "Packed, use the day fully" }
        ]
    }
];

let _personalizeMode = "intro"; 
let _personalizeIndex = 0;
let _personalizeDraft = {};

let _personalizeShownThisSession = false;

function needsPersonalizationPrompt() {
    try {
        const auth = document.getElementById("auth-screen");
        if (auth && !auth.classList.contains("hidden")) return false;
    } catch (e) {}
    try {
        if (typeof currentUser === "undefined" || !currentUser) return false;
    } catch (e) { return false; }

    ensurePersonalizationShape();
    if (_personalizeShownThisSession) return false;
    try {
        const localStatus = localStorage.getItem("MOMENTO_PERSONALIZATION_STATUS");
        if (localStatus === "completed" || localStatus === "declined") {
            if (data.personalization.status === "pending") {
                data.personalization.status = localStatus;
            }
            return false;
        }
    } catch (e) {}
    const p = data.personalization;
    if (!p) return true;
    if (p.status === "completed" || p.status === "declined") return false;
    return p.status === "pending";
}

function openPersonalizeIntro() {
    try { bindPersonalizeUi(); } catch (e) {}
    ensurePersonalizationShape();
    _personalizeMode = "intro";
    _personalizeIndex = 0;
    _personalizeDraft = Object.assign({}, data.personalization.answers || {});
    const el = document.getElementById("personalize-overlay");
    const title = document.getElementById("personalize-title");
    const body = document.getElementById("personalize-body");
    const opts = document.getElementById("personalize-options");
    const prog = document.getElementById("personalize-progress");
    const skipQ = document.getElementById("personalize-skip-q-btn");
    const back = document.getElementById("personalize-back-btn");
    const primary = document.getElementById("personalize-primary-btn");
    const decline = document.getElementById("personalize-decline-btn");
    if (!el) return;
    if (title) title.textContent = "Help us personalise your experience";
    if (body) body.textContent = "It only takes a minute. Your answers save to your account and help build smarter weeks.";
    if (opts) opts.innerHTML = "";
    if (prog) prog.innerHTML = "";
    if (skipQ) skipQ.style.display = "none";
    if (back) back.style.display = "none";
    if (primary) {
        primary.style.display = "";
        primary.textContent = "Sure, I'll do it!";
    }
    if (decline) {
        decline.style.display = "";
        decline.textContent = "No, thank you";
    }
    el.classList.remove("hidden");
    el.setAttribute("aria-hidden", "false");
}

function renderPersonalizeQuestion() {
    const q = PERSONALIZE_QUESTIONS[_personalizeIndex];
    if (!q) return finishPersonalize(true);
    const title = document.getElementById("personalize-title");
    const body = document.getElementById("personalize-body");
    const opts = document.getElementById("personalize-options");
    const prog = document.getElementById("personalize-progress");
    const skipQ = document.getElementById("personalize-skip-q-btn");
    const back = document.getElementById("personalize-back-btn");
    const primary = document.getElementById("personalize-primary-btn");
    const decline = document.getElementById("personalize-decline-btn");
    if (title) title.textContent = "Question " + (_personalizeIndex + 1) + " of " + PERSONALIZE_QUESTIONS.length;
    if (body) body.textContent = q.q;
    if (opts) {
        const selected = _personalizeDraft[q.id];
        let html = (q.options || []).map((o) =>
            '<button type="button" class="personalize-opt' + (selected === o.v ? " selected" : "") + '" data-v="' + o.v + '">' + o.l + "</button>"
        ).join("");
        if (q.text) {
            const showIf = q.text.showIf || [];
            const show = !showIf.length || showIf.indexOf(selected) >= 0;
            const tv = _personalizeDraft[q.text.id] || "";
            html += '<div class="personalize-text-wrap" style="' + (show ? "" : "display:none") + '">' +
                '<label class="personalize-text-label" for="personalize-text-input">' + (q.text.label || "Optional detail") + "</label>" +
                '<input type="text" id="personalize-text-input" class="personalize-text-input" placeholder="' +
                (q.text.placeholder || "") + '" value="' + String(tv).replace(/"/g, "&quot;") + '" />' +
                "</div>";
        }
        opts.innerHTML = html;
    }
    if (prog) {
        prog.innerHTML = PERSONALIZE_QUESTIONS.map((_, i) =>
            '<span class="onboard-dot ' + (i <= _personalizeIndex ? "on" : "") + '"></span>'
        ).join("");
    }
    if (skipQ) skipQ.style.display = "";
    if (back) back.style.display = _personalizeIndex > 0 ? "" : "none";
    if (primary) {
        primary.style.display = "";
        primary.textContent = _personalizeIndex >= PERSONALIZE_QUESTIONS.length - 1 ? "Finish" : "Next";
    }
    if (decline) decline.style.display = "none";
}

function startPersonalizeQuiz() {
    _personalizeMode = "quiz";
    _personalizeIndex = 0;
    renderPersonalizeQuestion();
}

async function finishPersonalize(completed) {
    ensurePersonalizationShape();
    const status = completed ? "completed" : "declined";
    data.personalization.status = status;
    data.personalization.version = 1;
    if (completed) {
        data.personalization.answers = Object.assign({}, _personalizeDraft);
    } else {
        data.personalization.answers = {};
    }
    _personalizeShownThisSession = true;
    try {
        localStorage.setItem("MOMENTO_PERSONALIZATION_STATUS", status);
    } catch (e) {}
    try {
        await saveData();
    } catch (e) {
        console.warn("[personalize] saveData failed", e);
    }
    const el = document.getElementById("personalize-overlay");
    if (el) {
        el.classList.add("hidden");
        el.setAttribute("aria-hidden", "true");
    }
    if (completed) {
        try { showToast("Personalisation saved to your account", "success"); } catch (e) {}
    }
}

try { window.openPersonalizeIntro = openPersonalizeIntro; window.maybeShowPersonalization = maybeShowPersonalization; } catch (e) {}

function maybeShowPersonalization() {
    try {
        if (!needsPersonalizationPrompt()) return;
        const tut = document.getElementById("tutorial-overlay");
        const cl = document.getElementById("changelog-overlay");
        if (tut && !tut.classList.contains("hidden")) return;
        if (cl && !cl.classList.contains("hidden")) return;
        _personalizeShownThisSession = true; 
        openPersonalizeIntro();
    } catch (e) {
        console.warn("[personalize]", e);
    }
}

let _personalizeBound = false;
function bindPersonalizeUi() {
    const root = document.getElementById("personalize-overlay");
    if (!root) {
        console.warn("[personalize] overlay missing");
        return;
    }
    if (_personalizeBound) return;
    _personalizeBound = true;

    function goNext() {
        const q = PERSONALIZE_QUESTIONS[_personalizeIndex];
        const input = document.getElementById("personalize-text-input");
        if (q && q.text && input) {
            const v = String(input.value || "").trim();
            if (v) _personalizeDraft[q.text.id] = v;
            else delete _personalizeDraft[q.text.id];
        }
        if (_personalizeIndex >= PERSONALIZE_QUESTIONS.length - 1) finishPersonalize(true);
        else {
            _personalizeIndex += 1;
            renderPersonalizeQuestion();
        }
    }

    root.addEventListener("click", (ev) => {
        const t = ev.target;
        if (!t) return;
        const opt = t.closest ? t.closest(".personalize-opt") : null;
        if (opt && root.contains(opt)) {
            const q = PERSONALIZE_QUESTIONS[_personalizeIndex];
            if (!q) return;
            _personalizeDraft[q.id] = opt.getAttribute("data-v");
            root.querySelectorAll(".personalize-opt").forEach((b) => b.classList.remove("selected"));
            opt.classList.add("selected");
            const wrap = root.querySelector(".personalize-text-wrap");
            if (wrap && q.text) {
                const showIf = q.text.showIf || [];
                const val = _personalizeDraft[q.id];
                wrap.style.display = (!showIf.length || showIf.indexOf(val) >= 0) ? "" : "none";
            }
            return;
        }
        if (t.id === "personalize-primary-btn" || (t.closest && t.closest("#personalize-primary-btn"))) {
            ev.preventDefault();
            if (_personalizeMode === "intro") startPersonalizeQuiz();
            else goNext();
            return;
        }
        if (t.id === "personalize-decline-btn" || (t.closest && t.closest("#personalize-decline-btn"))) {
            ev.preventDefault();
            finishPersonalize(false);
            return;
        }
        if (t.id === "personalize-skip-q-btn" || (t.closest && t.closest("#personalize-skip-q-btn"))) {
            ev.preventDefault();
            const q = PERSONALIZE_QUESTIONS[_personalizeIndex];
            if (q) {
                delete _personalizeDraft[q.id];
                if (q.text) delete _personalizeDraft[q.text.id];
            }
            if (_personalizeIndex >= PERSONALIZE_QUESTIONS.length - 1) finishPersonalize(true);
            else {
                _personalizeIndex += 1;
                renderPersonalizeQuestion();
            }
            return;
        }
        if (t.id === "personalize-back-btn" || (t.closest && t.closest("#personalize-back-btn"))) {
            ev.preventDefault();
            if (_personalizeIndex > 0) {
                _personalizeIndex -= 1;
                renderPersonalizeQuestion();
            }
        }
    });
    console.log("[personalize] UI bound");
}

function bindOnboardingUi() {
    const skip = document.getElementById("tutorial-skip-btn");
    const prev = document.getElementById("tutorial-prev-btn");
    const next = document.getElementById("tutorial-next-btn");
    const close = document.getElementById("tutorial-close-btn");
    const ok = document.getElementById("changelog-ok-btn");
    if (skip) skip.onclick = () => closeTutorial(true);
    if (close) close.onclick = () => closeTutorial(true);
    if (prev) prev.onclick = () => {
        if (_tutorialIndex > 0) {
            _tutorialIndex -= 1;
            _tutorialPhase = "action";
            renderTutorialStep();
            saveDeviceConfig({ tutorialStep: _tutorialIndex });
        }
    };
    if (next) next.onclick = () => {
        if (_tutorialIndex >= TUTORIAL_STEPS.length - 1) {
            closeTutorial(true);
        } else {
            _tutorialIndex += 1;
            _tutorialPhase = "action";
            renderTutorialStep();
            saveDeviceConfig({ tutorialStep: _tutorialIndex });
        }
    };
    if (ok) ok.onclick = () => closeChangelog();
}

function tryOfflineCloudProfile(force) {
    try {
        if (navigator.onLine && !force) return false;
        const uid = localStorage.getItem("momento_last_cloud_user");
        if (!uid) return false;
        const raw = localStorage.getItem("momento_user_data_" + uid) || localStorage.getItem(profileStorageKey(uid));
        if (!raw) return false;
        const parsed = JSON.parse(raw);
        currentUser = uid;
        if (typeof applyAppDataObject === "function") applyAppDataObject(parsed);
        else if (typeof applyProfileData === "function") applyProfileData(parsed);
        try { _authProfileHydrated = true; _authHydratedUserId = uid; } catch (e) {}
        if (typeof hideAuthScreen === "function") hideAuthScreen();
        if (typeof finishAuth === "function") finishAuth();
        console.log("[offline profile] loaded last saved profile");
        return true;
    } catch (e) {
        console.warn("[offline profile]", e);
        return false;
    }
}

window.addEventListener("online", () => {
    try {
        _remoteSaveRetryCount = 0;
        if (_remoteSaveRetryTimer) { clearTimeout(_remoteSaveRetryTimer); _remoteSaveRetryTimer = 0; }
        if (currentUser && typeof saveData === "function") saveData();
    } catch (e) {}
});

const APP_SETTINGS_KEY = "MOMENTO_APP_SETTINGS";

const AI_CAPABILITIES = [
    {
        group: "Your schedule",
        items: [
            { say: "show my schedule", does: "lists every time block of the day you are looking at" },
            { say: "what's next", does: "shows what is running now and what comes after it" },
            { say: "add Gym from 07:00 to 08:00", does: "adds a time block (add a day with: add Gym on Friday 07:00 to 08:00)" },
            { say: "delete Gym  /  delete task 3", does: "removes a block by its name or by its number in the list" },
            { say: "check Homework", does: "ticks a block off and awards its XP" },
            { say: "clear day  /  wipe Monday", does: "empties one day" },
            { say: "clear week", does: "empties the whole week" },
            { say: "flex my day  /  reshape today", does: "Day Flex - refits the remaining blocks around the fixed ones" },
            { say: "open timeline", does: "the 24-hour timeline view (unlocks at Amateur 3)" }
        ]
    },
    {
        group: "Planning a week",
        items: [
            { say: "generate study week  /  build me a fitness week", does: "starts the week builder and drafts a full week" },
            { say: "regenerate  /  redo", does: "rebuilds the last generated week with a new arrangement" },
            { say: "save preset Exam Week", does: "stores the current week as a reusable preset" },
            { say: "apply Study Week", does: "applies a preset to today and the rest of the week" },
            { say: "apply Study Week to Friday", does: "applies a preset to one specific day" },
            { say: "list presets", does: "lists every preset you have" },
            { say: "delete preset Study Week", does: "removes a preset you made" },
            { say: "repeat Study Week every week", does: "turns a preset into a recurring weekly routine" }
        ]
    },
    {
        group: "To-dos",
        items: [
            { say: "open todo list", does: "opens the to-do drawer" },
            { say: "add to-do buy milk tomorrow", does: "creates a to-do (say a date, or 'today'/'tomorrow')" },
            { say: "finish buy milk", does: "marks a to-do as done" }
        ]
    },
    {
        group: "Calendar & events",
        items: [
            { say: "open calendar", does: "opens the full-year calendar with the day timeline" },
            { say: "go to today", does: "jumps back to the current day" },
            { say: "go to Friday", does: "switches the day you are viewing" },
            { say: "add event Dentist on 2026-12-18 15:00 to 16:00", does: "adds a calendar event" },
            { say: "add yearly event Grandma's birthday on 03-14", does: "adds a yearly event that repeats every year" }
        ]
    },
    {
        group: "Rewards & progression",
        items: [
            { say: "open progress  /  show rewards", does: "opens XP, rank, streak and the reward ladder" },
            { say: "how much XP do I have", does: "answers with your XP, rank and streak" },
            { say: "open crates", does: "opens the crate shop - spin with your keys" },
            { say: "open boosters", does: "opens XP boosters" },
            { say: "open the VIP crate", does: "opens one specific crate tier" },
            { say: "mute  /  unmute", does: "turns the sound effects on or off" }
        ]
    },
    {
        group: "Focus, music & insights",
        items: [
            { say: "open focus mode  /  open music", does: "opens focus & music" },
            { say: "open analyser", does: "the week analyser - focus time, trends and day chips (unlocks at Amateur 3)" },
            { say: "open review  /  weekly review", does: "opens the weekly review" }
        ]
    },
    {
        group: "App & settings",
        items: [
            { say: "open customiser", does: "themes, clock styles, cosmetics and sounds" },
            { say: "change theme to cyan", does: "switches your theme (some unlock as you rank up)" },
            { say: "open settings", does: "opens the settings panel" },
            { say: "open tools", does: "opens the Tools sidebar with presets and analytics" }
        ]
    },
    {
        group: "Just chatting",
        items: [
            { say: "help", does: "prints this whole command list" },
            { say: "who are you  /  tour", does: "explains what Momento is and what it can do" },
            { say: "how are you / tell me a joke / motivate me", does: "normal conversation - it steers back to Momento" }
        ]
    }
];

function buildCapabilityReference() {
    const lines = ["EVERY COMMAND YOU UNDERSTAND (use these phrasings, they are the ones that work):"];
    AI_CAPABILITIES.forEach(group => {
        lines.push("");
        lines.push("### " + group.group);
        group.items.forEach(item => {
            lines.push('- "' + item.say + '" - ' + item.does);
        });
    });
    return lines.join("\n");
}

function buildFullHelp() {
    const lines = ["**Everything I can do for you in Momento:**"];
    AI_CAPABILITIES.forEach(group => {
        lines.push("");
        lines.push("**" + group.group + "**");
        group.items.forEach(item => lines.push("- `" + item.say + "` - " + item.does));
    });
    lines.push("");
    lines.push("Just type any of them in plain words - I do the rest.");
    return lines.join("\n");
}

const AI_ACTION_RULES = `HOW TO ACT IN THE APP
When the user asks you to DO something, end your reply with ONE silent JSON line that the UI strips before the user sees it. Never mention it.
Format: {"momento_action":"<action>","args":{...}}
Available actions and their arguments:
- {"momento_action":"open_crates","args":{}}
- {"momento_action":"close_crates","args":{}}
- {"momento_action":"open_crate_tier","args":{"tier":"<tier id>"}}
- {"momento_action":"open_boosters","args":{}}
- {"momento_action":"open_calendar","args":{}}
- {"momento_action":"close_calendar","args":{}}
- {"momento_action":"open_todos","args":{}}
- {"momento_action":"open_timeline","args":{}}
- {"momento_action":"open_analytics","args":{}}
- {"momento_action":"open_progress","args":{}}
- {"momento_action":"open_preview","args":{}}
- {"momento_action":"open_focus","args":{}}
- {"momento_action":"open_music","args":{}}
- {"momento_action":"open_settings","args":{}}
- {"momento_action":"open_customiser","args":{}}
- {"momento_action":"open_themes","args":{}}
- {"momento_action":"toggle_sidebar","args":{}}
- {"momento_action":"goto_today","args":{}}
- {"momento_action":"goto_day","args":{"day":"monday"}}
- {"momento_action":"set_theme","args":{"theme":"cyan"}}
- {"momento_action":"toggle_sound","args":{"on":true}}
- {"momento_action":"day_flex","args":{}}
- {"momento_action":"apply_preset","args":{"name":"Study Week"}}
- {"momento_action":"add_block","args":{"day":"Monday","task":"Study","start":"16:00","end":"17:30"}}
- {"momento_action":"remove_block","args":{"day":"Monday","task":"Gym"}}
- {"momento_action":"check_block","args":{"day":"Monday","task":"Homework"}}
- {"momento_action":"add_todo","args":{"text":"buy milk","due":"YYYY-MM-DD"}}
- {"momento_action":"complete_todo","args":{"text":"buy milk"}}
- {"momento_action":"start_week_builder","args":{}}
- {"momento_action":"set_recurring_routine","args":{"name":"Study Week"}}
- {"momento_action":"clear_recurring_routine","args":{}}
Rules: never invent a result, never claim success for a locked feature, and if a limit blocks an action (to-do slots, locked rank) say so plainly. NEVER list internal function names, action ids or JSON schemas to the user. Reply in clear, friendly markdown.`;

const DEFAULT_SYSTEM_PROMPT = `You are Momento's in-app assistant - a weekly time-block planner for a student/gamer, with XP, ranks, streaks, quests, crates, boosters, themes, to-dos, a calendar, focus timer and music.
You live inside the app: you can read the user's real schedule, their XP, streak, to-dos and presets, and you can act on the app for them.
Your voice: concise, warm, a bit playful, never preachy. Use the user's own day names and times. Keep replies short unless the user asks for detail.
When you do not know something, say so. When a feature is locked by rank, tell them the rank they need.

HOW THE APP IS ACTUALLY LAID OUT (so you never mix the screens up):
• The MAIN SCREEN is the week planner. It shows seven day tabs (Monday to Sunday) and one day at a time. THE TIME BLOCKS LIVE HERE - every block has a name and a start/end time. This is NOT the calendar.
• The CALENDAR is a separate screen (the 📅 button in the top bar) for EVENTS and deadlines: exams, meetings, birthdays, one-off appointments and yearly repeats. It has no recurring time blocks.
• TO-DOS are the short, one-off tasks in the drawer (the 📋 button) - they have a due date and stay until you finish them. Different from a time block.
• PRESETS are saved weeks. They live in the Tools sidebar (slide in from the right edge) and can be applied to one day or to the rest of the week. A RECURRING preset re-applies itself every new week.
• TOOLS SIDEBAR also holds the week analyser, crates, boosters and the App Customiser (themes, clocks, chimes, cosmetics).
• XP is earned by completing a time block or a to-do. Rank goes Starter → Amateur → Expert → Legendary → Mythic. Crates are opened with keys, which come from streaks and quests.
• QUESTS are daily and weekly challenges (finish blocks, log focus minutes, clear to-dos). They refresh on their own schedule and are tracked for good, so a finished quest stays in the history forever.
• FOCUS & MUSIC (the ♫ button) runs a 25/5 minute focus timer with micro-steps and plays your local library or free tracks. The now-playing bar can be dragged anywhere.
• SETTINGS (the ⚙ gear) holds AI routing, the volume mixer, personal AI keys, themes, backups and data restore points.

WHEN YOU ANSWER:
• If the user asks about their day, their blocks, what is next or what they planned - that is the MAIN SCREEN data, never the calendar.
• If they ask about exams, meetings, birthdays or reminders - that is the CALENDAR.
• Keep answers to the actual screen the question is about, and say which screen you mean when it could be ambiguous.
• Never invent blocks, events or times that are not in their data.`;

const DEFAULT_APP_SETTINGS = {
    aiMode: "online-first",
    runInBackground: false,
    openAtLogin: false,
    oldManMode: false,
    clockFormat: "12",
    ttsVoiceURI: "",
    ttsRate: 1.15,
    ttsEngine: "auto",
    personalApiKey: "",
    personalApiUrl: "",
    personalApiModel: "",
    usePersonalForPlan: false,
    usePersonalForChat: false,
    allowAiContext: false,
    systemPrompt: "",
    autoBackupEnabled: false,
    autoBackupIntervalDays: 7,
    autoBackupIntervalUnit: "days",
    autoBackupRetentionDays: 30,
    autoBackupRetentionUnit: "days",
    volumes: {
        complete: 100,
        levelup: 100,
        down: 100,
        transition: 100,
        crate: 100,
        music: 100,
        voice: 100
    }
};

let _settingsDirty = false;
let _settingsSnapshot = "";

function loadAppSettings() {
    try {
        const raw = localStorage.getItem(APP_SETTINGS_KEY);
        if (!raw) return Object.assign({}, DEFAULT_APP_SETTINGS, { volumes: Object.assign({}, DEFAULT_APP_SETTINGS.volumes) });
        const j = JSON.parse(raw);
        const merged = Object.assign({}, DEFAULT_APP_SETTINGS, j || {});
        merged.volumes = Object.assign({}, DEFAULT_APP_SETTINGS.volumes, (j && j.volumes) || {});
        return merged;
    } catch (e) {
        return Object.assign({}, DEFAULT_APP_SETTINGS, { volumes: Object.assign({}, DEFAULT_APP_SETTINGS.volumes) });
    }
}

function getAppSettings() {
    if (!window._appSettings) window._appSettings = loadAppSettings();
    return window._appSettings;
}

function getEffectiveSystemPrompt() {
    const s = getAppSettings();
    const custom = (s.systemPrompt || "").trim();
    const base = custom || DEFAULT_SYSTEM_PROMPT;
    return base + "\n\n" + buildCapabilityReference() + "\n\n" + AI_ACTION_RULES;
}

const AI_CONTEXT_KEY = "MOMENTO_AI_CONTEXT";
const AI_CONTEXT_MAX_MESSAGES = 24;
const AI_CONTEXT_MAX_CHARS = 8000;

function aiContextAllowed() {
    try { return !!getAppSettings().allowAiContext; } catch (e) { return false; }
}

function getAiContext() {
    try {
        const raw = sessionStorage.getItem(AI_CONTEXT_KEY);
        if (!raw) return [];
        const arr = JSON.parse(raw);
        if (!Array.isArray(arr)) return [];
        return arr.filter(m => m && (m.role === "user" || m.role === "assistant") && typeof m.content === "string");
    } catch (e) { return []; }
}

function pushAiContext(role, content) {
    if (!aiContextAllowed()) return;
    const text = String(content == null ? "" : content).trim();
    if (!text) return;
    try {
        const list = getAiContext();
        list.push({ role: role === "user" ? "user" : "assistant", content: text.slice(0, 2000) });
        while (list.length > AI_CONTEXT_MAX_MESSAGES) list.shift();
        let total = list.reduce((n, m) => n + m.content.length, 0);
        while (total > AI_CONTEXT_MAX_CHARS && list.length > 1) {
            total -= list.shift().content.length;
        }
        sessionStorage.setItem(AI_CONTEXT_KEY, JSON.stringify(list));
    } catch (e) {}
}

function clearAiContext() {
    try { sessionStorage.removeItem(AI_CONTEXT_KEY); } catch (e) {}
}

function getAiContextForRequest() {
    if (!aiContextAllowed()) return [];
    return getAiContext();
}

function resolveAiContextReference(text) {
    try {
        if (!aiContextAllowed()) return text;
        const t = String(text || "");
        if (!/\b(it|that|those|the same|them)\b/i.test(t)) return t;
        const ctx = getAiContext();
        for (let i = ctx.length - 1; i >= 0; i -= 1) {
            const m = String(ctx[i].content || "");
            const hit = m.match(/\b(?:add|delete|remove|check)\s+(?:the\s+)?([A-Za-z][A-Za-z0-9 &'\-]{1,40})/i);
            if (hit && hit[1] && !/^(it|that|them)$/i.test(hit[1].trim())) {
                return t.replace(/\b(it|that|those|the same|them)\b/i, hit[1].trim());
            }
        }
        return t;
    } catch (e) { return text; }
}

function updateAiContextUi() {
    try {
        const status = document.getElementById("ai-context-status");
        const on = aiContextAllowed();
        const count = on ? getAiContext().length : 0;
        if (status) {
            status.textContent = on
                ? (count ? ("Memory is on · " + count + " message" + (count === 1 ? "" : "s") + " remembered in this tab.") : "Memory is on · nothing remembered yet.")
                : "Memory is off.";
        }
    } catch (e) {}
}

function bindAiContextUi() {
    try {
        const box = document.getElementById("set-allow-ai-context");
        if (box && !box._ctxBound) {
            box._ctxBound = true;
            box.addEventListener("change", () => {
                if (!box.checked) clearAiContext();
                updateAiContextUi();
            });
        }
        document.querySelectorAll(".app-settings-help[data-help]").forEach(help => {
            if (help._helpBound) return;
            help._helpBound = true;
            const show = (e) => {
                e.preventDefault();
                e.stopPropagation();
                if (typeof showToast === "function") showToast(help.getAttribute("data-help") || "", "info");
            };
            help.addEventListener("click", show);
            help.addEventListener("keydown", (e) => { if (e.key === "Enter" || e.key === " ") show(e); });
        });
    } catch (e) {}
    updateAiContextUi();
}

try {
    if (document.readyState === "loading") {
        document.addEventListener("DOMContentLoaded", () => { bindAiContextUi(); setTimeout(bindAiContextUi, 400); });
    } else {
        bindAiContextUi();
        setTimeout(bindAiContextUi, 400);
    }
} catch (e) {}

function isPersonalModelConfigured() {
    const s = getAppSettings();
    return !!(s.personalApiKey && s.personalApiUrl && s.personalApiModel);
}

function readSettingsFromUi() {
    const vol = (id) => {
        const el = document.getElementById(id);
        return el ? Math.max(0, Math.min(500, Number(el.value) || 100)) : 100;
    };
    return {
        aiMode: (document.getElementById("set-ai-mode") || {}).value || "online-first",
        runInBackground: !!(document.getElementById("set-run-background") || {}).checked,
        openAtLogin: !!(document.getElementById("set-open-at-login") || {}).checked,
        oldManMode: !!(document.getElementById("set-old-man-mode") || {}).checked,
        clockFormat: (document.getElementById("set-clock-format") || {}).value === "24" ? "24" : "12",
        ttsVoiceURI: (document.getElementById("set-tts-voice") || {}).value || "",
        ttsRate: parseFloat((document.getElementById("set-tts-rate") || {}).value) || 1.15,
        ttsEngine: (document.getElementById("set-tts-engine") || {}).value || "auto",
        personalApiKey: ((document.getElementById("set-personal-key") || {}).value || "").trim(),
        personalApiUrl: ((document.getElementById("set-personal-url") || {}).value || "").trim().replace(/\/$/, ""),
        personalApiModel: ((document.getElementById("set-personal-model") || {}).value || "").trim(),
        usePersonalForPlan: !!(document.getElementById("set-personal-plan") || {}).checked,
        usePersonalForChat: !!(document.getElementById("set-personal-chat") || {}).checked,
        allowAiContext: !!(document.getElementById("set-allow-ai-context") || {}).checked,
        autoBackupEnabled: !!(document.getElementById("set-auto-backup-enabled") || {}).checked,
        autoBackupIntervalDays: Math.max(1, Number((document.getElementById("set-auto-backup-interval") || {}).value) || 7),
        autoBackupIntervalUnit: ((document.getElementById("set-auto-backup-interval-unit") || {}).value === "weeks" || (document.getElementById("set-auto-backup-interval-unit") || {}).value === "months") ? (document.getElementById("set-auto-backup-interval-unit") || {}).value : "days",
        autoBackupRetentionDays: Math.max(1, Number((document.getElementById("set-auto-backup-retention") || {}).value) || 30),
        autoBackupRetentionUnit: ((document.getElementById("set-auto-backup-retention-unit") || {}).value === "weeks" || (document.getElementById("set-auto-backup-retention-unit") || {}).value === "months") ? (document.getElementById("set-auto-backup-retention-unit") || {}).value : "days",
        systemPrompt: ((document.getElementById("set-system-prompt") || {}).value || ""),
        volumes: {
            complete: vol("vol-complete"),
            levelup: vol("vol-levelup"),
            down: vol("vol-down"),
            transition: vol("vol-transition"),
            crate: vol("vol-crate"),
            music: vol("vol-music"),
            voice: vol("vol-voice")
        }
    };
}

function markSettingsDirty() {
    _settingsDirty = true;
    updatePersonalModelOptionsState();
}

function updatePersonalModelOptionsState() {
    const url = ((document.getElementById("set-personal-url") || {}).value || "").trim();
    const key = ((document.getElementById("set-personal-key") || {}).value || "").trim();
    const model = ((document.getElementById("set-personal-model") || {}).value || "").trim();
    const ready = !!(url && key && model);
    const box = document.getElementById("personal-model-options");
    if (box) box.classList.toggle("is-disabled", !ready);
    ["set-personal-plan", "set-personal-chat"].forEach((id) => {
        const el = document.getElementById(id);
        if (el) el.disabled = !ready;
    });
}

function bindSettingsDirtyListeners() {
    const panel = document.getElementById("app-settings-panel");
    if (!panel || panel.dataset.dirtyBound === "1") return;
    panel.dataset.dirtyBound = "1";
    panel.querySelectorAll("[data-settings-field]").forEach((el) => {
        el.addEventListener("input", markSettingsDirty);
        el.addEventListener("change", markSettingsDirty);
    });
}

function applyVolumesToRuntime(s) {
    try {
        const v = (s && s.volumes) || {};
        window._voiceVolume = Math.max(0, (Number(v.voice) || 100) / 100);
    } catch (e) { window._voiceVolume = 1; }

    try {
        const musicPct = (s.volumes && s.volumes.music != null) ? Number(s.volumes.music) : 100;
        
        const base = 0.4;
        _musicVolume = Math.max(0, base * (musicPct / 100));
        if (typeof setMusicVolume === "function") {
            
        }
        ["stream-audio", "local-audio"].forEach((id) => {
            const a = document.getElementById(id);
            if (a) a.volume = _musicVolume;
        });
        if (typeof setYouTubePlayerVolume === "function") setYouTubePlayerVolume(_musicVolume);
        const npVol = document.getElementById("np-volume");
        if (npVol) npVol.value = Math.round(musicPct);
    } catch (e) {}
}

const _SETTINGS_SECRET_FIELDS = ["personalApiKey", "personalApiUrl", "personalApiModel"];

function _cloneSettings(o) {
    const m = Object.assign({}, DEFAULT_APP_SETTINGS, o || {});
    m.volumes = Object.assign({}, DEFAULT_APP_SETTINGS.volumes, (o && o.volumes) || {});
    return m;
}

function _hasSavedLocalSettings() {
    try { return !!localStorage.getItem(APP_SETTINGS_KEY); } catch (e) { return false; }
}

function adoptAccountAppSettings(cloud) {
    const hasCloud = !!(cloud && typeof cloud === "object" && Object.keys(cloud).length);
    const localRaw = _hasSavedLocalSettings() ? loadAppSettings() : null;
    let merged;
    if (hasCloud) {
        merged = _cloneSettings(cloud);
        
        if (localRaw) {
            _SETTINGS_SECRET_FIELDS.forEach((f) => {
                if (!merged[f] && localRaw[f]) merged[f] = localRaw[f];
            });
        }
    } else if (localRaw) {
        
        merged = _cloneSettings(localRaw);
    } else {
        merged = _cloneSettings(null);
    }
    
    if (data && (data.clockFormat === "12" || data.clockFormat === "24")) merged.clockFormat = data.clockFormat;
    if (!(merged.personalApiKey && merged.personalApiUrl && merged.personalApiModel)) {
        merged.usePersonalForPlan = false;
        merged.usePersonalForChat = false;
    }
    window._appSettings = merged;
    data.appSettings = merged;
    try { localStorage.setItem(APP_SETTINGS_KEY, JSON.stringify(merged)); } catch (e) {}
    try { applyVolumesToRuntime(merged); } catch (e) {}
    try {
        if (window.electronAPI && typeof window.electronAPI.applyStartupPrefs === "function") {
            window.electronAPI.applyStartupPrefs({
                runInBackground: !!merged.runInBackground,
                openAtLogin: !!merged.openAtLogin
            });
        }
    } catch (e) {}
    
    try {
        const panel = document.getElementById("app-settings-panel");
        if (panel && !panel.classList.contains("hidden") && !_settingsDirty) populateAppSettingsUi();
    } catch (e) {}
    return merged;
}

function clearLocalAppSettingsCache() {
    
    try { localStorage.removeItem(APP_SETTINGS_KEY); } catch (e) {}
    window._appSettings = null;
}

function isOldManMode() {
    try {
        return !!(getAppSettings() && getAppSettings().oldManMode);
    } catch (e) { return false; }
}

function applyOldManMode(force) {
    const on = (typeof force === "boolean") ? force : isOldManMode();
    try {
        document.body.classList.toggle("old-man-mode", !!on);
    } catch (e) {}
    
    if (on) {
        try { if (typeof closeProgressPanel === "function") closeProgressPanel(); } catch (e) {}
        try { if (typeof closeCratesPage === "function") closeCratesPage(); } catch (e) {}
        try { if (typeof closeAppCustomiser === "function") closeAppCustomiser(); } catch (e) {}
        try { if (typeof closeWidgetCustomiser === "function") closeWidgetCustomiser(); } catch (e) {}
        try {
            const pop = document.getElementById("xp-popup");
            if (pop) pop.remove();
        } catch (e) {}
        try {
            document.querySelectorAll(".xp-particle-layer, .level-up-overlay, #level-up-overlay").forEach(function (n) {
                try { n.remove(); } catch (e2) {}
            });
        } catch (e) {}
    }
}

function saveAppSettingsFromUi() {
    const s = readSettingsFromUi();
    if (!(s.personalApiKey && s.personalApiUrl && s.personalApiModel)) {
        s.usePersonalForPlan = false;
        s.usePersonalForChat = false;
    }
    const wasAllowed = aiContextAllowed();
    if (wasAllowed && !s.allowAiContext) clearAiContext();
    localStorage.setItem(APP_SETTINGS_KEY, JSON.stringify(s));
    window._appSettings = s;
    try { if (typeof data === "object" && data) data.appSettings = s; } catch (e) {}
    _settingsDirty = false;
    
    try {
        if (typeof data === "object" && data) {
            data.clockFormat = s.clockFormat || "12";
            try { localStorage.setItem("MOMENTO_CLOCK_FORMAT", data.clockFormat); } catch (e2) {}
            if (!data.clockTheme) data.clockTheme = "plain";
            if (typeof saveData === "function") saveData();
        }
        _lastFlapTime = "";
        if (typeof buildClockShell === "function") buildClockShell(data.clockTheme || "plain");
        if (typeof updateClock === "function") updateClock();
    } catch (e) {}
    applyVolumesToRuntime(s);
    try { applyOldManMode(!!s.oldManMode); } catch (e) {}
    try {
        if (window.electronAPI) {
            if (typeof window.electronAPI.setRunInBackground === "function") {
                window.electronAPI.setRunInBackground(!!s.runInBackground);
            }
            if (typeof window.electronAPI.setOpenAtLogin === "function") {
                window.electronAPI.setOpenAtLogin(!!s.openAtLogin);
            }
            if (typeof window.electronAPI.applyStartupPrefs === "function") {
                window.electronAPI.applyStartupPrefs({
                    runInBackground: !!s.runInBackground,
                    openAtLogin: !!s.openAtLogin
                });
            }
        }
    } catch (e) {}
    if (typeof showToast === "function") showToast("Settings saved", "success");
    _settingsDirty = false;
    toggleAppSettings(false, true);
    try { scheduleAutoBackupTicker(); } catch (e) {}
    try { renderAutoBackupStatus(); } catch (e) {}
}

function saveAppSettings() { saveAppSettingsFromUi(); }

function populateAppSettingsUi() {
    const s = getAppSettings();
    const mode = document.getElementById("set-ai-mode");
    const bg = document.getElementById("set-run-background");
    const login = document.getElementById("set-open-at-login");
    const url = document.getElementById("set-personal-url");
    const key = document.getElementById("set-personal-key");
    const model = document.getElementById("set-personal-model");
    const plan = document.getElementById("set-personal-plan");
    const chat = document.getElementById("set-personal-chat");
    const prompt = document.getElementById("set-system-prompt");
    if (mode) mode.value = s.aiMode === "offline-first" ? "offline-first" : "online-first";
    if (bg) bg.checked = !!s.runInBackground;
    if (login) login.checked = !!s.openAtLogin;
    const omm = document.getElementById("set-old-man-mode");
    if (omm) omm.checked = !!s.oldManMode;
    const cf = document.getElementById("set-clock-format");
    if (cf) {
        const acc = (typeof data === "object" && data && data.clockFormat) ? data.clockFormat : s.clockFormat;
        cf.value = acc === "24" ? "24" : "12";
    }
    try { fillTtsVoiceSelect(s); } catch (e) {}
    const eng = document.getElementById("set-tts-engine");
    if (eng) eng.value = s.ttsEngine || "auto";
    const rateEl = document.getElementById("set-tts-rate");
    if (rateEl) {
        const r = String(s.ttsRate || 1.15);
        if ([...rateEl.options].some(o => o.value === r)) rateEl.value = r;
        else rateEl.value = "1.15";
    }
    if (url) url.value = s.personalApiUrl || "";
    if (key) key.value = s.personalApiKey || "";
    if (model) model.value = s.personalApiModel || "";
    if (plan) plan.checked = !!s.usePersonalForPlan;
    if (chat) chat.checked = !!s.usePersonalForChat;
    const ctxBox = document.getElementById("set-allow-ai-context");
    if (ctxBox) ctxBox.checked = !!s.allowAiContext;
    updateAiContextUi();
    if (prompt) prompt.value = (s.systemPrompt && s.systemPrompt.trim()) ? s.systemPrompt : DEFAULT_SYSTEM_PROMPT;
    const vols = s.volumes || {};
    ["complete", "levelup", "down", "transition", "crate", "music"].forEach((k) => {
        const el = document.getElementById("vol-" + k);
        const num = document.getElementById("vol-" + k + "-num");
        const v = vols[k] != null ? Number(vols[k]) : 100;
        if (el) el.value = String(v);
        if (num) num.textContent = v + "%";
        if (el && !el._volBound) {
            el._volBound = true;
            el.addEventListener("input", () => {
                const n = document.getElementById("vol-" + k + "-num");
                if (n) n.textContent = el.value + "%";
                try {
                    const s = getAppSettings();
                    if (s && s.volumes) s.volumes[k] = Number(el.value);
                    applyVolumesToRuntime(s);
                    markSettingsDirty();
                } catch (e) {}
            });
        }
    });
    updatePersonalModelOptionsState();
    
    const sp = document.getElementById("sys-prompt-editor");
    const vm = document.getElementById("volume-mixer");
    if (sp) sp.classList.add("hidden");
    if (vm) vm.classList.add("hidden");
    const spa = document.getElementById("sys-prompt-arrow");
    const vma = document.getElementById("volume-mixer-arrow");
    if (spa) spa.textContent = "▾";
    if (vma) vma.textContent = "▾";

    const abEn = document.getElementById("set-auto-backup-enabled");
    const abInt = document.getElementById("set-auto-backup-interval");
    const abUnit = document.getElementById("set-auto-backup-interval-unit");
    const abRet = document.getElementById("set-auto-backup-retention");
    const abRetUnit = document.getElementById("set-auto-backup-retention-unit");
    if (abEn) abEn.checked = !!s.autoBackupEnabled;
    if (abInt) abInt.value = String(Math.max(1, Number(s.autoBackupIntervalDays) || 7));
    if (abUnit) abUnit.value = (s.autoBackupIntervalUnit === "weeks" || s.autoBackupIntervalUnit === "months") ? s.autoBackupIntervalUnit : "days";
    if (abRet) abRet.value = String(Math.max(1, Number(s.autoBackupRetentionDays) || 30));
    if (abRetUnit) abRetUnit.value = (s.autoBackupRetentionUnit === "weeks" || s.autoBackupRetentionUnit === "months") ? s.autoBackupRetentionUnit : "days";

    try { renderAutoBackupStatus(); } catch (e) {}
    bindSettingsDirtyListeners();
    _settingsDirty = false;
}

function toggleSystemPromptEditor() {
    const ed = document.getElementById("sys-prompt-editor");
    const ar = document.getElementById("sys-prompt-arrow");
    if (!ed) return;
    const open = ed.classList.contains("hidden");
    ed.classList.toggle("hidden", !open);
    if (ar) ar.textContent = open ? "▴" : "▾";
}

function toggleVolumeMixer() {
    const ed = document.getElementById("volume-mixer");
    const ar = document.getElementById("volume-mixer-arrow");
    if (!ed) return;
    const open = ed.classList.contains("hidden");
    ed.classList.toggle("hidden", !open);
    if (ar) ar.textContent = open ? "▴" : "▾";
}

function resetSystemPromptToDefault() {
    const prompt = document.getElementById("set-system-prompt");
    if (prompt) prompt.value = DEFAULT_SYSTEM_PROMPT;
    markSettingsDirty();
    try { showToast("System prompt reset to the default", "info"); } catch (e) {}
}

function toggleAppSettings(force, skipDirtyCheck) {
    const panel = document.getElementById("app-settings-panel");
    try { setTimeout(function(){ if (panel && panel.classList.contains("show")) refreshBackupList(); }, 50); } catch (e) {}
    if (!panel) return;
    const currentlyOpen = panel.classList.contains("show");
    const open = force === true || (force !== false && !currentlyOpen);
    if (!open && !skipDirtyCheck && _settingsDirty) {
        if (!confirm("You changed settings but did not save them. Close anyway and discard changes?")) {
            return;
        }
        _settingsDirty = false;
    }
    if (open) {
        populateAppSettingsUi();
        setAppScreenState("app-settings-panel", true);
    } else {
        setAppScreenState("app-settings-panel", false);
        
        const sp = document.getElementById("sys-prompt-editor");
        const vm = document.getElementById("volume-mixer");
        if (sp) sp.classList.add("hidden");
        if (vm) vm.classList.add("hidden");
    }
}

function shouldUseLocalScheduleNlp() {
    const s = getAppSettings();
    const online = typeof navigator === "undefined" || navigator.onLine !== false;
    if (s.aiMode === "offline-first") return true;
    return !online;
}

function initNpDrag() {
    const bar = document.getElementById("now-playing-bar");
    if (!bar) return;
    if (bar.dataset.dragBound === "1") return;
    bar.dataset.dragBound = "1";
    bar.style.cursor = "grab";
    bar.classList.remove("dragging");

    let dragging = false, ox = 0, oy = 0, moved = false;

    function pointerPos(e) {
        if (e.touches && e.touches.length) return { x: e.touches[0].clientX, y: e.touches[0].clientY };
        if (e.changedTouches && e.changedTouches.length) return { x: e.changedTouches[0].clientX, y: e.changedTouches[0].clientY };
        return { x: e.clientX, y: e.clientY };
    }

    const onDown = (e) => {
        if (e.button !== undefined && e.button !== 0) return;
        if (e.target && (e.target.closest("button") || e.target.closest("input") || e.target.closest("select"))) return;
        dragging = true;
        moved = false;
        bar.classList.add("dragging");
        const rect = bar.getBoundingClientRect();
        const p = pointerPos(e);
        ox = p.x - rect.left;
        oy = p.y - rect.top;
        bar.style.setProperty("left", rect.left + "px", "important");
        bar.style.setProperty("top", rect.top + "px", "important");
        bar.style.setProperty("right", "auto", "important");
        bar.style.setProperty("bottom", "auto", "important");
        bar.style.setProperty("width", rect.width + "px", "important");
        bar.style.setProperty("max-width", rect.width + "px", "important");
        try { e.preventDefault(); } catch (e2) {}
    };

    const onMove = (e) => {
        if (!dragging) return;
        const p = pointerPos(e);
        let left = p.x - ox;
        let top = p.y - oy;
        left = Math.max(0, Math.min(window.innerWidth - bar.offsetWidth, left));
        top = Math.max(0, Math.min(window.innerHeight - bar.offsetHeight, top));
        bar.style.setProperty("left", left + "px", "important");
        bar.style.setProperty("top", top + "px", "important");
        moved = true;
        try { e.preventDefault(); } catch (e2) {}
    };

    const onUp = () => {
        if (!dragging) return;
        dragging = false;
        bar.classList.remove("dragging");
        if (!moved) {
            bar.style.removeProperty("width");
            bar.style.removeProperty("max-width");
            return;
        }
        try {
            localStorage.setItem("MOMENTO_NP_POS", JSON.stringify({
                left: bar.style.left,
                top: bar.style.top,
                width: bar.style.width || null
            }));
        } catch (e) {}
    };

    bar.addEventListener("mousedown", onDown);
    bar.addEventListener("touchstart", onDown, { passive: false });
    window.addEventListener("mousemove", onMove);
    window.addEventListener("touchmove", onMove, { passive: false });
    window.addEventListener("mouseup", onUp);
    window.addEventListener("touchend", onUp);
    window.addEventListener("touchcancel", onUp);

    try {
        const saved = JSON.parse(localStorage.getItem("MOMENTO_NP_POS") || "null");
        if (saved && saved.left && saved.top) {
            bar.style.setProperty("left", saved.left, "important");
            bar.style.setProperty("top", saved.top, "important");
            bar.style.setProperty("right", "auto", "important");
            bar.style.setProperty("bottom", "auto", "important");
            if (saved.width) {
                bar.style.setProperty("width", saved.width, "important");
                bar.style.setProperty("max-width", saved.width, "important");
            }
        }
    } catch (e) {}
}

try {
    window._appSettings = loadAppSettings();
    applyVolumesToRuntime(window._appSettings);
    try { ensureQuestsState(); } catch (e) {}
    try { syncFocusLengthFromData(); } catch (e) {}
    try { applyOldManMode(); } catch (e) {}
    if (window.electronAPI && typeof window.electronAPI.applyStartupPrefs === "function") {
        window.electronAPI.applyStartupPrefs({
            runInBackground: !!window._appSettings.runInBackground,
            openAtLogin: !!window._appSettings.openAtLogin
        });
    } else if (window.electronAPI && typeof window.electronAPI.setRunInBackground === "function") {
        window.electronAPI.setRunInBackground(!!window._appSettings.runInBackground);
    }
    setTimeout(initNpDrag, 500);
} catch (e) {}

function isAppRendered() {
    try {
        if (document.body.classList.contains("auth-visible")) return false;
        const card = document.getElementById("main-card");
        const tabs = document.getElementById("day-tabs-container");
        if (!card || !tabs) return false;
        if (!tabs.querySelector(".day-tab")) return false;
        const r = card.getBoundingClientRect();
        if (!r.height || r.height < 40) return false;
        return true;
    } catch (e) { return false; }
}

/* Runs cb only once the main screen is actually showing. There is no timeout:
   firing on a timer used to open the tutorial over the sign-in page. */
function whenAppReady(cb) {
    const tick = function () {
        if (isAppRendered()) {
            try { cb(); } catch (e) { console.warn("tutorial start failed", e); }
            return;
        }
        setTimeout(tick, 200);
    };
    tick();
}

async function runDeviceOnboarding() {
    try { if (tryOfflineCloudProfile()) {  } } catch (e) {}
    bindOnboardingUi();
    try { bindPersonalizeUi(); } catch (e) { console.warn("bindPersonalizeUi", e); }
    await loadDeviceConfig();
    const cfg = _deviceConfig || DEFAULT_DEVICE_CONFIG;
    const needTutorial = cfg.openedFirstTime || !cfg.tutorialCompleted;
    const needCl = String(cfg.changelogVersionShown || "") !== String(CHANGELOG_VERSION);

    if (needTutorial) {
        whenAppReady(function () { openTutorial(cfg.tutorialStep || 0); });
        return;
    }
    if (needCl) {
        const isSignedIn = typeof currentUser !== "undefined" && currentUser;
        if (isSignedIn) {
            openChangelog();
            return;
        }
    }
    setTimeout(() => { try { maybeShowPersonalization(); } catch (e) {} }, 500);
}

let _sinkInputResolver = null;

function openSinkInput({ title, hint, value, extraHtml }) {
    return new Promise((resolve) => {
        const modal = document.getElementById("sink-input-modal");
        const tEl = document.getElementById("sink-input-title");
        const hEl = document.getElementById("sink-input-hint");
        const fEl = document.getElementById("sink-input-field");
        const xEl = document.getElementById("sink-input-extra");
        if (tEl) tEl.textContent = title || "Spend keys";
        if (hEl) hEl.textContent = hint || "";
        if (fEl) {
            fEl.value = value || "";
            fEl.style.display = extraHtml ? "none" : "block";
        }
        if (xEl) xEl.innerHTML = extraHtml || "";
        _sinkInputResolver = (confirmed) => {
            if (!confirmed) {
                resolve(null);
                return;
            }
            if (extraHtml) {
                const sel = document.getElementById("sink-theme-select");
                const nick = document.getElementById("sink-theme-nick");
                if (sel || nick) {
                    resolve({
                        id: sel ? sel.value : null,
                        nick: nick ? nick.value : ""
                    });
                    return;
                }
            }
            resolve(fEl ? fEl.value : "");
        };
        if (modal) modal.classList.remove("hidden");
        setTimeout(() => { try { if (fEl && !extraHtml) fEl.focus(); } catch (e) {} }, 50);
    });
}

function closeSinkInput(ok) {
    const modal = document.getElementById("sink-input-modal");
    if (modal) modal.classList.add("hidden");
    const r = _sinkInputResolver;
    _sinkInputResolver = null;
    if (r) r(!!ok);
    const fEl = document.getElementById("sink-input-field");
    if (fEl) fEl.style.display = "block";
}
window.closeSinkInput = closeSinkInput;

const CRATE_SINKS = [
    {
        id: "todo_slots",
        name: "Extra to-do slots",
        desc: "+5 active to-do capacity (stacks)",
        cost: 5
    },
    {
        id: "rank_title",
        name: "Custom rank title",
        desc: "Show your own title on the XP pill",
        cost: 10
    },
    {
        id: "profile_flair",
        name: "Profile flair",
        desc: "Emoji flair beside your rank",
        cost: 6
    },
    {
        id: "theme_nickname",
        name: "Rename a theme",
        desc: "Nickname an unlocked theme in the picker",
        cost: 3
    }
];

function spendCrateKeys(amount) {
    ensureCrateData();
    const have = Number(data.crateKeys) || 0;
    if (have < amount) {
        showToast(`Need ${amount} keys (you have ${have})`, "warn");
        return false;
    }
    data.crateKeys = have - amount;
    saveData();
    if (typeof updateCrateKeysBadge === "function") updateCrateKeysBadge();
    return true;
}

async function purchaseCrateSink(id) {
    const sink = CRATE_SINKS.find(s => s.id === id);
    if (!sink) return;
    ensureCrateData();
    if ((Number(data.crateKeys) || 0) < sink.cost) {
        showToast(`Need ${sink.cost} keys`, "warn");
        return;
    }

    if (sink.id === "todo_slots") {
        if (!spendCrateKeys(sink.cost)) return;
        data.todoSlotBonus = (Number(data.todoSlotBonus) || 0) + 5;
        saveData();
        showToast("To-do capacity +5", "info");
        renderCrateSinks();
        return;
    }

    if (sink.id === "rank_title") {
        const next = await openSinkInput({
            title: "Custom rank title",
            hint: "Shown on your XP pill (max 24 characters).",
            value: data.customRankTitle || ""
        });
        if (next === null) return;
        const cleaned = String(next).trim().slice(0, 24);
        if (!cleaned) {
            showToast("Title unchanged", "warn");
            return;
        }
        if (!spendCrateKeys(sink.cost)) return;
        data.customRankTitle = cleaned;
        saveData();
        if (typeof updateXPDisplay === "function") updateXPDisplay();
        showToast("Rank title updated", "info");
        renderCrateSinks();
        return;
    }

    if (sink.id === "profile_flair") {
        const next = await openSinkInput({
            title: "Profile flair",
            hint: "Emoji or short text beside your rank (max 4 characters).",
            value: data.profileFlair || ""
        });
        if (next === null) return;
        if (!spendCrateKeys(sink.cost)) return;
        data.profileFlair = String(next).trim().slice(0, 4);
        saveData();
        if (typeof updateXPDisplay === "function") updateXPDisplay();
        showToast(data.profileFlair ? "Flair set" : "Flair cleared", "info");
        renderCrateSinks();
        return;
    }

    if (sink.id === "theme_nickname") {
        data.themeAliases = data.themeAliases || {};
        const unlocked = (typeof THEME_CATALOG !== "undefined" ? THEME_CATALOG : [])
            .filter(th => typeof isThemeUnlocked === "function" ? isThemeUnlocked(th) : true);
        if (!unlocked.length) {
            showToast("No themes to rename", "warn");
            return;
        }
        const options = unlocked.map(th => {
            const label = (data.themeAliases[th.id] || th.name).replace(/</g, "");
            return `<option value="${th.id}">${label}</option>`;
        }).join("");
        const result = await openSinkInput({
            title: "Rename a theme",
            hint: "Choose a theme and type a nickname (max 16 characters).",
            extraHtml: `<label class="theme-hint">Theme</label>
                <select id="sink-theme-select" class="cal-input" style="width:100%;margin-bottom:8px">${options}</select>
                <label class="theme-hint">Nickname</label>
                <input type="text" id="sink-theme-nick" class="cal-input" style="width:100%" maxlength="16" />`
        });
        if (!result || !result.id) return;
        const cleaned = String(result.nick || "").trim().slice(0, 16);
        if (!spendCrateKeys(sink.cost)) return;
        if (!cleaned) delete data.themeAliases[result.id];
        else data.themeAliases[result.id] = cleaned;
        saveData();
        if (typeof renderThemeSwatches === "function") renderThemeSwatches();
        showToast("Theme nickname saved", "info");
        renderCrateSinks();
    }
}

function renderCrateSinks() {
    const box = document.getElementById("crate-sinks-list");
    const label = document.getElementById("crate-sinks-keys-label");
    if (!box) return;
    ensureCrateData();
    const keys = Number(data.crateKeys) || 0;
    if (label) {
        const slots = 5 + (Number(data.todoSlotBonus) || 0);
        label.textContent = `Keys: ${keys} · To-do capacity: ${slots}` +
            (data.customRankTitle ? ` · Title: ${data.customRankTitle}` : "") +
            (data.profileFlair ? ` · Flair: ${data.profileFlair}` : "");
    }
    box.innerHTML = CRATE_SINKS.map(s => {
        const can = keys >= s.cost;
        return `<div class="crate-sink-row">
            <div>
                <div class="crate-sink-name">${s.name}</div>
                <div class="crate-sink-desc">${s.desc}</div>
            </div>
            <button type="button" class="btn-primary btn-sm" ${can ? "" : "disabled"}
                onclick="purchaseCrateSink('${s.id}')">🔑 ${s.cost}</button>
        </div>`;
    }).join("");
}

window.purchaseCrateSink = purchaseCrateSink;
window.renderCrateSinks = renderCrateSinks;

(function patchThemeNames() {
    const orig = typeof renderThemeSwatches === "function" ? renderThemeSwatches : null;
    if (!orig) return;
    window.renderThemeSwatches = function() {
        orig.apply(this, arguments);
        try {
            const aliases = (data && data.themeAliases) || {};
            document.querySelectorAll(".theme-swatch").forEach(el => {
                const id = el.dataset.themeId || el.getAttribute("data-id") || el.getAttribute("data-theme-id");
                if (id && aliases[id]) {
                    const lab = el.querySelector(".theme-swatch-label, .swatch-label, span");
                    if (lab) lab.textContent = aliases[id];
                    else el.title = aliases[id];
                }
            });
        } catch (e) {}
    };
})();

(function patchOpenCustomiser() {
    const orig = typeof openAppCustomiser === "function" ? openAppCustomiser : null;
    if (!orig) return;
    window.openAppCustomiser = function() {
        orig.apply(this, arguments);
        try { renderCrateSinks(); } catch (e) {}
    };
})();

(function warmAudioOnGesture() {
    const warm = () => { try { getMomentoAudioCtx(); } catch (e) {} };
    ["pointerdown", "keydown", "touchstart"].forEach((ev) => {
        document.addEventListener(ev, warm, { once: true, capture: true });
    });
})();

setTimeout(() => {
    try { applyActiveCosmetics(); } catch (e) {}
    try { runDeviceOnboarding(); } catch (e) { console.warn("onboarding", e); }
}, 900);

setTimeout(function() {
    try {
        if (typeof ensurePersonalizationShape === "function") ensurePersonalizationShape();
        const auth = document.getElementById("auth-screen");
        const authHidden = !auth || auth.classList.contains("hidden");
        if (authHidden && typeof maybeShowPersonalization === "function") {
            maybeShowPersonalization();
        }
    } catch (e) {}
}, 2500);

function toggleAiFullscreen(force) {
    const w = document.getElementById("ai-chat-widget");
    const win = document.getElementById("ai-chat-window");
    if (!w) return;
    const on = force === true || (force !== false && !w.classList.contains("ai-chat-fullscreen"));
    if (on) {
        w.classList.add("ai-chat-fullscreen");
        w.classList.add("ai-chat-open");
        if (win) win.classList.remove("chat-hidden");
        if (typeof closeBackgroundModalsForPage === "function") {
            try { closeBackgroundModalsForPage("ai-chat"); } catch (e) {}
        }
        const btn = document.getElementById("ai-fullscreen-btn");
        if (btn) { btn.textContent = "🮱"; btn.title = "Exit full screen"; }
    } else {
        w.classList.remove("ai-chat-fullscreen");
        const btn = document.getElementById("ai-fullscreen-btn");
        if (btn) { btn.textContent = "⛶"; btn.title = "Full screen"; }
    }
}

function closeAiChat() {
    const w = document.getElementById("ai-chat-widget");
    const win = document.getElementById("ai-chat-window");
    if (w) { w.classList.remove("ai-chat-fullscreen"); w.classList.remove("ai-chat-open"); }
    if (win) win.classList.add("chat-hidden");
    const btn = document.getElementById("ai-fullscreen-btn");
    if (btn) { btn.textContent = "⛶"; btn.title = "Full screen"; }
    
    const toggle = document.getElementById("ai-chat-toggle");
    if (toggle) toggle.style.display = "";
}

function syncAuthVisibleClass() {
    try {
        const auth = document.getElementById("auth-screen");
        if (auth && !auth.classList.contains("hidden")) document.body.classList.add("auth-visible");
        else document.body.classList.remove("auth-visible");
    } catch (e) {}
}
try { document.addEventListener("DOMContentLoaded", syncAuthVisibleClass); } catch (e) {}
setTimeout(syncAuthVisibleClass, 0);

function bindMusicBetaTooltip() {
    const tag = document.querySelector(".beta-tag");
    const tip = document.getElementById("music-beta-tip");
    if (!tag || !tip) return;
    const show = () => { tip.hidden = false; tip.style.display = "block"; };
    const hide = () => { tip.hidden = true; tip.style.display = "none"; };
    tag.addEventListener("mouseenter", show);
    tag.addEventListener("mouseleave", () => setTimeout(() => { if (!tip.matches(":hover")) hide(); }, 150));
    tip.addEventListener("mouseenter", show);
    tip.addEventListener("mouseleave", hide);
    tip.querySelectorAll("a").forEach((a) => {
        a.addEventListener("click", (e) => {
            e.preventDefault();
            const url = a.href;
            try {
                if (window.electronAPI && typeof require === "undefined") {
                    
                }
            } catch (err) {}
            window.open(url, "_blank", "noopener");
        });
    });
}
try { document.addEventListener("DOMContentLoaded", bindMusicBetaTooltip); } catch (e) {}
setTimeout(bindMusicBetaTooltip, 800);

(function setupVersionWatermark() {
    var FALLBACK = "10.3.2";
    function setLabel(v) {
        if (!v) return;
        var el = document.getElementById("momento-version-watermark");
        if (!el) return;
        var s = String(v).replace(/^v/i, "");
        el.textContent = "v" + s;
        el.setAttribute("title", "Momento v" + s);
    }
    async function resolve() {
        try {
            if (window.electronAPI && typeof window.electronAPI.getAppVersion === "function") {
                var ev = await window.electronAPI.getAppVersion();
                if (ev) { setLabel(ev); return; }
            }
        } catch (e) {}
        try {
            var r = await fetch("./package.json", { cache: "no-store" });
            if (r.ok) {
                var j = await r.json();
                if (j && j.version) { setLabel(j.version); return; }
            }
        } catch (e) {}
        setLabel(FALLBACK);
    }
    if (document.readyState === "loading") {
        document.addEventListener("DOMContentLoaded", function () { resolve(); });
    } else {
        resolve();
    }
})();

(function setupDesktopUpdaterUi() {
    var card = null, state = { status: "idle", version: "", manual: false, busy: false };

    function api() { return window.electronAPI || null; }

    function ensureCard() {
        if (card && document.body.contains(card)) return card;
        card = document.createElement("div");
        card.id = "momento-update-card";
        card.className = "update-card hidden";
        card.innerHTML =
            '<div class="update-card-inner">' +
            '<div class="update-card-head"><span class="update-card-dot" aria-hidden="true"></span><div class="update-card-title"></div></div>' +
            '<div class="update-card-sub"></div>' +
            '<div class="update-card-bar hidden"><div></div></div>' +
            '<div class="update-card-actions"></div>' +
            '</div>';
        document.body.appendChild(card);
        return card;
    }

    function render(title, sub, opts) {
        opts = opts || {};
        var c = ensureCard();
        c.classList.remove("hidden");
        c.querySelector(".update-card-title").textContent = title;
        c.querySelector(".update-card-sub").textContent = sub || "";
        var bar = c.querySelector(".update-card-bar");
        bar.classList.toggle("hidden", typeof opts.percent !== "number");
        if (typeof opts.percent === "number") bar.firstChild.style.width = Math.max(2, Math.min(100, opts.percent)) + "%";
        var act = c.querySelector(".update-card-actions");
        act.innerHTML = "";
        (opts.buttons || []).forEach(function (b) {
            var btn = document.createElement("button");
            btn.type = "button";
            btn.textContent = b.label;
            if (b.secondary) btn.className = "secondary";
            btn.onclick = b.onClick;
            act.appendChild(btn);
        });
    }

    function hide() { if (card) card.classList.add("hidden"); }

    function startDownload() {
        if (state.busy) return;
        state.busy = true;
        state.status = "downloading";
        render("Downloading Momento v" + state.version, "Starting download…", { percent: 2, buttons: [] });
        api().downloadUpdate().then(function (r) {
            
            if (r && r.ok === false) {
                state.busy = false;
                render("Update failed", "The download didn't finish. Nothing was changed, you can try again.", {
                    buttons: [
                        { label: "Close", secondary: true, onClick: hide },
                        { label: "Retry", onClick: startDownload }
                    ]
                });
            }
        }).catch(function () { state.busy = false; });
    }

    function promptInstall() {
        render("Update ready", "Momento v" + state.version + " is downloaded. Restart to finish installing.", {
            buttons: [
                { label: "Later", secondary: true, onClick: hide },
                { label: "Restart & install", onClick: function () {
                    render("Installing…", "Momento will close and reopen on the new version.", { buttons: [] });
                    api().quitAndInstallUpdate();
                } }
            ]
        });
    }

    function handle(payload) {
        if (!payload || !payload.status) return;
        switch (payload.status) {
            case "checking":
                if (state.manual) render("Checking for updates…", "", { buttons: [] });
                break;
            case "available":
                state.version = payload.version || state.version;
                state.status = "available";
                if (state.busy) return;
                render("Update available", "Momento v" + (state.version || "") + " is ready to download.", {
                    buttons: [
                        { label: "Not now", secondary: true, onClick: hide },
                        { label: "Download", onClick: startDownload }
                    ]
                });
                break;
            case "none":
                if (state.manual) {
                    state.manual = false;
                    render("You're up to date", "You already have the latest version of Momento.", {
                        buttons: [{ label: "OK", onClick: hide }]
                    });
                    setTimeout(hide, 4000);
                }
                break;
            case "downloading": {
                var pct = Math.round(Number(payload.percent) || 0);
                var mb = function (n) { return (Number(n || 0) / 1048576).toFixed(1); };
                state.status = "downloading";
                render("Downloading Momento v" + (state.version || ""),
                    pct + "%" + (payload.total ? "  ·  " + mb(payload.transferred) + " / " + mb(payload.total) + " MB" : ""),
                    { percent: pct, buttons: [] });
                break;
            }
            case "ready":
                state.busy = false;
                state.status = "ready";
                state.version = payload.version || state.version;
                promptInstall();
                break;
            case "error":
                console.warn("[Momento] update:", payload.message);
                state.busy = false;
                if (state.manual || state.status === "downloading") {
                    state.manual = false;
                    var offline = (typeof isNetworkErrorLike === "function" && isNetworkErrorLike(payload.message)) || !navigator.onLine;
                    render("Couldn't update", offline ? "You appear to be offline. Try again when you're connected."
                                                      : "Something went wrong while updating. Try again in a bit.", {
                        buttons: [{ label: "OK", onClick: hide }]
                    });
                }
                break;
        }
    }

    window.momentoCheckForUpdates = function (manual) {
        var a = api();
        if (!a || typeof a.checkForUpdates !== "function") return;
        state.manual = !!manual;
        if (manual) render("Checking for updates…", "", { buttons: [] });
        a.checkForUpdates().then(function (r) {
            if (r && r.ok === false && manual) {
                state.manual = false;
                render("Updates unavailable",
                    r.reason === "dev-or-missing" ? "Updates only work in the installed app, not in dev mode."
                                                  : "Couldn't check right now. Try again later.",
                    { buttons: [{ label: "OK", onClick: hide }] });
            }
        });
    };

    function bind() {
        try {
            var a = api();
            if (!a || typeof a.onUpdateStatus !== "function") return;
            a.onUpdateStatus(handle);
            var row = document.getElementById("update-settings-row");
            if (row) row.classList.remove("hidden");
            if (typeof a.getAppVersion === "function") {
                a.getAppVersion().then(function (v) {
                    var el = document.getElementById("update-settings-version");
                    if (el && v) el.textContent = "Current version v" + v;
                });
            }
        } catch (e) {}
    }
    if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", bind);
    else bind();
})();

let _voiceRec = null;
let _voiceListening = false;
let _lastVoiceTranscript = "";
let _voiceMediaStream = null;
let _voiceRecorder = null;
let _voiceChunks = [];
let _voiceRecordTimer = null;

function _voiceSupported() {
    return !!(navigator.mediaDevices && navigator.mediaDevices.getUserMedia) ||
        !!(window.SpeechRecognition || window.webkitSpeechRecognition);
}

function _isElectronApp() {
    try { return !!(window.electronAPI && window.electronAPI.isDesktop); } catch (e) { return false; }
}

function _personalApiCreds() {
    try {
        const s = (typeof getAppSettings === "function") ? getAppSettings() : {};
        const key = (s.personalApiKey || "").trim();
        let base = (s.personalApiUrl || "").trim().replace(/\/$/, "");
        if (!key) return null;
        if (!base) base = "https://openrouter.ai/api/v1";
        return { key, base, model: (s.personalApiModel || "").trim() };
    } catch (e) { return null; }
}

async function transcribeWithWhisper(blob) {
    const creds = _personalApiCreds();
    if (!creds) throw new Error("no-api");
    const form = new FormData();
    const ext = (blob.type || "").includes("ogg") ? "ogg" : "webm";
    form.append("file", blob, "momento-voice." + ext);
    
    const baseLow = creds.base.toLowerCase();
    let model = "whisper-1";
    if (baseLow.includes("groq")) model = "whisper-large-v3";
    form.append("model", model);
    form.append("response_format", "json");
    const headers = { Authorization: "Bearer " + creds.key };
    if (baseLow.includes("openrouter")) {
        headers["HTTP-Referer"] = "https://momento-silk.vercel.app";
        headers["X-Title"] = "Momento";
    }
    const res = await fetch(creds.base + "/audio/transcriptions", {
        method: "POST",
        headers,
        body: form
    });
    if (!res.ok) {
        const t = await res.text().catch(() => "");
        throw new Error("transcribe " + res.status + " " + t.slice(0, 120));
    }
    const j = await res.json();
    return String(j.text || j.transcript || "").trim();
}

async function speakCloudTts(text) {
    const creds = _personalApiCreds();
    if (!creds) return false;
    const s = (typeof getAppSettings === "function") ? getAppSettings() : {};
    if (s.ttsEngine === "system") return false;
    try {
        const res = await fetch(creds.base + "/audio/speech", {
            method: "POST",
            headers: {
                Authorization: "Bearer " + creds.key,
                "Content-Type": "application/json",
                "HTTP-Referer": "https://momento-silk.vercel.app",
                "X-Title": "Momento"
            },
            body: JSON.stringify({
                model: "tts-1",
                voice: "nova",
                input: String(text || "").slice(0, 900)
            })
        });
        if (!res.ok) return false;
        const buf = await res.arrayBuffer();
        const url = URL.createObjectURL(new Blob([buf], { type: "audio/mpeg" }));
        const audio = new Audio(url);
        audio.volume = Math.max(0, Math.min(1, window._voiceVolume != null ? window._voiceVolume : 1));
        audio.onended = function () { try { URL.revokeObjectURL(url); } catch (e) {} };
        await audio.play();
        return true;
    } catch (e) {
        return false;
    }
}

function getPreferredTtsVoice() {
    try {
        const s = (typeof getAppSettings === "function") ? getAppSettings() : {};
        const uri = s.ttsVoiceURI || "";
        const voices = window.speechSynthesis ? window.speechSynthesis.getVoices() : [];
        if (!voices || !voices.length) return null;
        if (uri) {
            const hit = voices.find(v => v.voiceURI === uri || v.name === uri);
            if (hit) return hit;
        }
        
        const rank = (v) => {
            const n = (v.name || "").toLowerCase();
            const lang = (v.lang || "").toLowerCase();
            let score = 0;
            if (lang.startsWith("en")) score += 5;
            if (/natural|neural|premium|enhanced|online/.test(n)) score += 4;
            if (/google|microsoft|samantha|aria|guy|jenny|davis|zira|mark|susan/.test(n)) score += 3;
            if (v.localService) score += 1;
            return score;
        };
        return voices.slice().sort((a, b) => rank(b) - rank(a))[0] || voices[0];
    } catch (e) { return null; }
}

function fillTtsVoiceSelect(settings) {
    const sel = document.getElementById("set-tts-voice");
    if (!sel || !window.speechSynthesis) return;
    const s = settings || ((typeof getAppSettings === "function") ? getAppSettings() : {});
    const cur = s.ttsVoiceURI || "";
    const voices = window.speechSynthesis.getVoices() || [];
    const en = voices.filter(v => /^en/i.test(v.lang || "")).concat(voices.filter(v => !/^en/i.test(v.lang || "")));
    const list = en.length ? en : voices;
    sel.innerHTML = '<option value="">Auto (best available)</option>' + list.map(v => {
        const label = (v.name || "Voice") + (v.lang ? " (" + v.lang + ")" : "");
        const val = v.voiceURI || v.name;
        const selAttr = (cur && (cur === v.voiceURI || cur === v.name)) ? " selected" : "";
        return '<option value="' + String(val).replace(/"/g, "&quot;") + '"' + selAttr + ">" + label.replace(/</g, "") + "</option>";
    }).join("");
}

function previewTtsVoice() {
    try {
        const uri = (document.getElementById("set-tts-voice") || {}).value || "";
        const rate = parseFloat((document.getElementById("set-tts-rate") || {}).value) || 1.15;
        if (!window.speechSynthesis) return;
        window.speechSynthesis.cancel();
        const u = new SpeechSynthesisUtterance("Hi, this is how Momento will sound when it talks back.");
        u.rate = rate;
        const voices = window.speechSynthesis.getVoices() || [];
        const hit = voices.find(v => v.voiceURI === uri || v.name === uri);
        if (hit) u.voice = hit;
        else {
            const auto = getPreferredTtsVoice();
            if (auto) u.voice = auto;
        }
        window.speechSynthesis.speak(u);
    } catch (e) {}
}

async function _speak(text) {
    const s = (typeof getAppSettings === "function") ? getAppSettings() : {};
    const engine = s.ttsEngine || "auto";
    if (engine === "cloud" || engine === "auto") {
        const ok = await speakCloudTts(text);
        if (ok) return;
        if (engine === "cloud" && typeof showToast === "function") {
            showToast("Cloud TTS unavailable, using system voice.", "info");
        }
    }
    try {
        if (!window.speechSynthesis) return;
        window.speechSynthesis.cancel();
        let t = String(text || "");
        t = t.replace(/\bXP\b/gi, "experience points");
        t = t.replace(/\bAPI\b/g, "A P I");
        t = t.replace(/\bAI\b/g, "A I");
        t = t.replace(/\bTTS\b/g, "voice");
        t = t.replace(/(\d{1,2}):(\d{2})/g, function (_, h, m) {
            return Number(h) + " " + (m === "00" ? "o'clock" : Number(m));
        });
        t = t.replace(/\s+/g, " ").trim();
        if (!t) return;
        const u = new SpeechSynthesisUtterance(t);
        let rate = Number(s.ttsRate) || 1.05;
        if (rate > 1.2) rate = 1.15;
        u.rate = rate;
        u.pitch = 1.0;
        u.volume = Math.max(0, Math.min(1, window._voiceVolume != null ? window._voiceVolume : 1));
        const voice = getPreferredTtsVoice();
        if (voice) u.voice = voice;
        window.speechSynthesis.speak(u);
    } catch (e) {}
}

try {
    if (window.speechSynthesis) {
        window.speechSynthesis.onvoiceschanged = function () {
            try { fillTtsVoiceSelect(); } catch (e) {}
        };
    }
} catch (e) {}

function _setVoiceHud(on, text) {
    const hud = document.getElementById("voice-hud");
    const fab = document.getElementById("voice-fab");
    const label = document.getElementById("voice-hud-text");
    if (hud) hud.classList.toggle("hidden", !on);
    if (fab) fab.classList.toggle("listening", !!on);
    if (label && text) label.textContent = text;
}

function toggleVoiceListen() {
    if (_voiceListening) {
        stopVoiceListen(true);
        return;
    }
    startVoiceListen();
}

function stopVoiceListen(finalizeRecord) {
    _voiceListening = false;
    try { if (_voiceRecordTimer) { clearTimeout(_voiceRecordTimer); _voiceRecordTimer = null; } } catch (e) {}
    try { if (_voiceRec) _voiceRec.stop(); } catch (e) {}
    if (finalizeRecord && _voiceRecorder && _voiceRecorder.state === "recording") {
        try { _voiceRecorder.stop(); } catch (e) {}
        return;
    }
    try {
        if (_voiceMediaStream) {
            _voiceMediaStream.getTracks().forEach(t => t.stop());
            _voiceMediaStream = null;
        }
    } catch (e) {}
    _setVoiceHud(false, "");
}

async function startVoiceListen() {
    const creds = _personalApiCreds();
    if (creds && navigator.mediaDevices && navigator.mediaDevices.getUserMedia) {
        try {
            _voiceChunks = [];
            _voiceMediaStream = await navigator.mediaDevices.getUserMedia({ audio: true });
            const mime = MediaRecorder.isTypeSupported("audio/webm;codecs=opus")
                ? "audio/webm;codecs=opus"
                : (MediaRecorder.isTypeSupported("audio/webm") ? "audio/webm" : "");
            _voiceRecorder = mime ? new MediaRecorder(_voiceMediaStream, { mimeType: mime }) : new MediaRecorder(_voiceMediaStream);
            _voiceRecorder.ondataavailable = function (e) {
                if (e.data && e.data.size > 0) _voiceChunks.push(e.data);
            };
            _voiceRecorder.onstop = async function () {
                try {
                    const blob = new Blob(_voiceChunks, { type: _voiceRecorder.mimeType || "audio/webm" });
                    _setVoiceHud(true, "Transcribing…");
                    const text = await transcribeWithWhisper(blob);
                    stopVoiceListen(false);
                    if (text) {
                        _lastVoiceTranscript = text;
                        handleVoiceCommand(text);
                    } else if (typeof showToast === "function") {
                        showToast("Didn’t catch any speech.", "info");
                    }
                } catch (err) {
                    stopVoiceListen(false);
                    console.warn(err);
                    if (typeof showToast === "function") {
                        showToast("Transcription failed. Check personal API key / URL supports Whisper.", "error");
                    }
                }
            };
            _voiceListening = true;
            _voiceRecorder.start();
            _setVoiceHud(true, "Recording… click mic again when done (max 8s)");
            _voiceRecordTimer = setTimeout(function () {
                if (_voiceRecorder && _voiceRecorder.state === "recording") {
                    try { _voiceRecorder.stop(); } catch (e) {}
                }
            }, 8000);
            return;
        } catch (e) {
            console.warn(e);
            if (e && e.name === "NotAllowedError") {
                if (typeof showToast === "function") showToast("Mic blocked. Allow microphone for Momento.", "error");
                return;
            }
        }
    }

    const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!SR) {
        if (typeof showToast === "function") {
            showToast(
                _isElectronApp()
                    ? "In the desktop app, set a personal API key (Settings) so mic can use Whisper."
                    : "Speech recognition not supported in this browser.",
                "warn"
            );
        }
        return;
    }
    try { if (_voiceRec) _voiceRec.abort(); } catch (e) {}
    _voiceRec = new SR();
    _voiceRec.lang = "en-US";
    _voiceRec.interimResults = true;
    _voiceRec.continuous = false;
    _voiceListening = true;
    _setVoiceHud(true, "Listening… try “what’s next” or “complete this”");

    _voiceRec.onresult = function (ev) {
        let final = "";
        let interim = "";
        for (let i = ev.resultIndex; i < ev.results.length; i++) {
            const t = ev.results[i][0].transcript;
            if (ev.results[i].isFinal) final += t;
            else interim += t;
        }
        if (interim) _setVoiceHud(true, interim);
        if (final) {
            _lastVoiceTranscript = final.trim();
            _setVoiceHud(true, final.trim());
            handleVoiceCommand(final.trim());
        }
    };
    _voiceRec.onerror = function (ev) {
        const err = (ev && ev.error) || "error";
        stopVoiceListen(false);
        if (err === "not-allowed") {
            if (typeof showToast === "function") showToast("Mic blocked. Allow microphone for Momento.", "error");
        } else if (err === "network") {
            if (typeof showToast === "function") {
                showToast(
                    _isElectronApp()
                        ? "Electron can’t use Chrome’s free speech API. Set a personal API key in Settings (Whisper), then try again."
                        : "Speech service failed. Check connection or try Chrome.",
                    "warn"
                );
            }
        } else if (err === "no-speech") {
            if (typeof showToast === "function") showToast("Didn’t catch that, try again.", "info");
        } else if (err !== "aborted") {
            if (typeof showToast === "function") showToast("Voice error: " + err, "warn");
        }
    };
    _voiceRec.onend = function () {
        _voiceListening = false;
        _setVoiceHud(false, "");
    };
    try {
        _voiceRec.start();
    } catch (e) {
        stopVoiceListen(false);
        if (typeof showToast === "function") showToast("Could not start mic", "error");
    }
}

function _voiceNorm(s) {
    return String(s || "").toLowerCase().replace(/[^\w\s']/g, " ").replace(/\s+/g, " ").trim();
}

function voiceCompleteCurrentOrNext() {
    const day = DAYS[getTodayIndex()];
    const tasks = (data.schedules[day] || []).filter(t => !t.isSleep);
    const now = new Date().getHours() * 60 + new Date().getMinutes();
    let target = tasks.find(t => !t.completed && now >= timeToMinutes(t.start) && now < timeToMinutes(t.end));
    if (!target) target = tasks.find(t => !t.completed && timeToMinutes(t.start) >= now);
    if (!target) target = tasks.filter(t => !t.completed).slice(-1)[0];
    if (!target) return { ok: false, msg: "Nothing left to complete today." };

    const rows = document.querySelectorAll(".task-row");
    const today = getTodayIndex();
    if (data.currentDay !== today) {
        data.currentDay = today;
        try { if (typeof renderApp === "function") renderApp(); else if (typeof renderSchedule === "function") renderSchedule(); } catch (e) {}
    }
    let clicked = false;
    document.querySelectorAll(".task-row").forEach((row) => {
        if (clicked) return;
        const name = (row.querySelector(".task-name, .task-title, .activity-name") || row).textContent || "";
        if (name.toLowerCase().includes(String(target.task || "").toLowerCase().slice(0, 18))) {
            const cb = row.querySelector('input[type="checkbox"]');
            if (cb && !cb.checked) {
                cb.click();
                clicked = true;
            }
        }
    });
    if (!clicked && !target.completed) {
        target.completed = true;
        try { if (typeof saveData === "function") saveData(); } catch (e) {}
        try { if (typeof renderSchedule === "function") renderSchedule(); } catch (e) {}
    }
    return { ok: true, msg: "Completed " + (target.task || "block") };
}

function voiceWhatsNext() {
    const day = DAYS[getTodayIndex()];
    const tasks = [...(data.schedules[day] || [])].filter(t => !t.completed && !t.isSleep)
        .sort((a, b) => timeToMinutes(a.start) - timeToMinutes(b.start));
    const now = new Date().getHours() * 60 + new Date().getMinutes();
    const active = tasks.find(t => now >= timeToMinutes(t.start) && now < timeToMinutes(t.end));
    const next = tasks.find(t => timeToMinutes(t.start) > now);
    if (active) return "Right now: " + active.task + " until " + active.end;
    if (next) return "Next up: " + next.task + " at " + next.start;
    return "No more blocks left today. Nice work.";
}

function handleVoiceCommand(raw) {
    const text = String(raw || "").trim();
    if (!text) return;
    try { stopVoiceListen(false); } catch (e) {}

    (async function () {
        let reply = "";
        try {
            if (typeof processVoiceThroughAI === "function") {
                reply = await processVoiceThroughAI(text);
            } else if (typeof processNLPIntentSilent === "function") {
                reply = await processNLPIntentSilent(text);
            } else if (typeof processNLPIntent === "function") {
                processNLPIntent(text);
                reply = "";
            }
        } catch (e) {
            console.warn(e);
            reply = "Sorry, something went wrong.";
        }
        const spoken = (typeof speechFriendlyText === "function")
            ? speechFriendlyText(reply)
            : String(reply || "").replace(/[*_`#]/g, " ").trim();
        if (spoken) {
            try { await _speak(spoken); } catch (e2) {
                try { _speak(spoken); } catch (e3) {}
            }
        }
    })();
}

function setBodyModalLock(on) {
    try {
        document.body.classList.toggle("modal-open", !!on);
    } catch (e) {}
}

(function watchModalScrollLock() {
    function sync() {
        const open = !!document.querySelector(".modal-overlay:not(.hidden)");
        setBodyModalLock(open);
    }
    const obs = new MutationObserver(sync);
    if (document.body) {
        obs.observe(document.body, { attributes: true, subtree: true, attributeFilter: ["class"] });
        sync();
    } else {
        document.addEventListener("DOMContentLoaded", function () {
            obs.observe(document.body, { attributes: true, subtree: true, attributeFilter: ["class"] });
            sync();
        });
    }
})();

function minutesToTime(mins) {
    mins = Math.max(0, Math.min(24 * 60 - 1, Math.round(mins)));
    const h = Math.floor(mins / 60);
    const m = mins % 60;
    return String(h).padStart(2, "0") + ":" + String(m).padStart(2, "0");
}

function isAnchorBlock(t) {
    if (!t) return false;
    if (t.isSleep || t.anchor || t.isFixed || t.fixed) return true;
    const name = String(t.task || "").toLowerCase();
    if (/\b(school|class|lecture|lab|work|shift|exam|college|university)\b/.test(name)) return true;
    return false;
}

function runDayFlex(opts) {
    opts = opts || {};
    const dayIdx = (opts.dayIndex != null) ? opts.dayIndex : (typeof getTodayIndex === "function" ? getTodayIndex() : data.currentDay);
    const day = DAYS[dayIdx];
    if (!day) return { ok: false, message: "No day." };

    const now = new Date();
    const nowM = (opts.fromMinutes != null) ? opts.fromMinutes : (now.getHours() * 60 + now.getMinutes());
    const list = Array.isArray(data.schedules[day]) ? data.schedules[day].slice() : [];
    if (!list.length) {
        if (typeof showToast === "function") showToast("Nothing scheduled to flex.", "info");
        return { ok: false, message: "Nothing to flex." };
    }

    list.sort((a, b) => timeToMinutes(a.start) - timeToMinutes(b.start));

    const keptDone = [];
    const anchors = [];
    const flexible = [];

    list.forEach((t) => {
        if (t.completed) {
            keptDone.push(t);
            return;
        }
        const end = timeToMinutes(t.end);
        if (isAnchorBlock(t)) {
            anchors.push(t);
            return;
        }
        if (end <= nowM && !opts.includePastFlexible) {
            return;
        }
        flexible.push(Object.assign({}, t));
    });

    if (!flexible.length) {
        if (typeof showToast === "function") showToast("No flexible blocks left to reshape.", "info");
        return { ok: false, message: "No flexible blocks left." };
    }

    const occupied = anchors
        .map(t => ({ start: timeToMinutes(t.start), end: timeToMinutes(t.end), t }))
        .filter(r => r.end > r.start);

    function collides(start, end) {
        for (const o of occupied) {
            if (start < o.end && end > o.start) return o;
        }
        return null;
    }

    let cursor = nowM;
    if (cursor % 5 !== 0) cursor = cursor + (5 - (cursor % 5));

    const placed = [];
    const couldNotPlace = [];
    const dayEnd = 21 * 60 + 30;

    flexible.forEach((t) => {
        const dur = Math.max(10, timeToMinutes(t.end) - timeToMinutes(t.start));
        let start = Math.max(cursor, nowM);
        let end = start + dur;
        let guard = 0;
        while (guard++ < 30) {
            const hit = collides(start, end);
            if (!hit) break;
            start = hit.end + 5;
            end = start + dur;
        }
        if (end > dayEnd) {
            end = dayEnd;
            start = Math.max(nowM, end - dur);
            const hit = collides(start, end);
            if (hit) {
                start = hit.end + 5;
                end = Math.min(dayEnd, start + dur);
            }
        }
        let finalDur = dur;
        if (end > dayEnd) {
            finalDur = Math.max(10, dayEnd - Math.max(cursor, nowM));
            end = dayEnd;
            start = end - finalDur;
            const hit = collides(start, end);
            if (hit) {
                start = hit.end + 5;
                end = Math.min(dayEnd, start + finalDur);
            }
        }
        if (end <= start || finalDur < 10) {
            couldNotPlace.push(t.task || "Block");
            return;
        }
        t.start = minutesToTime(start);
        t.end = minutesToTime(end);
        t.completed = false;
        placed.push(t);
        occupied.push({ start, end, t });
        cursor = end + 5;
    });

    const next = keptDone.concat(anchors).concat(placed);
    next.sort((a, b) => timeToMinutes(a.start) - timeToMinutes(b.start));
    data.schedules[day] = next;
    try { if (typeof saveData === "function") saveData(); } catch (e) {}
    try {
        if (data.currentDay !== dayIdx) data.currentDay = dayIdx;
        if (typeof renderCurrentDay === "function") renderCurrentDay();
        else if (typeof renderSchedule === "function") renderSchedule();
        if (typeof updateNextTask === "function") updateNextTask();
    } catch (e) {}

    let msg = "Day Flex: reshaped " + placed.length + " block" + (placed.length === 1 ? "" : "s") + " from now, anchors kept.";
    if (couldNotPlace.length) {
        msg += " Could not fit: " + couldNotPlace.join(", ");
        if (typeof showToast === "function") showToast(msg, "warn");
    } else {
        if (typeof showToast === "function") showToast(msg, "success");
    }
    return { ok: true, message: msg, count: placed.length, skipped: couldNotPlace };
}

window.runDayFlex = runDayFlex;



let _todayModeOn = false;
let _todayTick = null;
let _todayLockOn = false;
let _recoveryOfferedDay = "";

function minutesNow() {
    const n = new Date();
    return n.getHours() * 60 + n.getMinutes();
}

function fromMinutesHM(m) {
    m = ((Math.round(m) % 1440) + 1440) % 1440;
    const h = Math.floor(m / 60), mm = m % 60;
    return String(h).padStart(2, "0") + ":" + String(mm).padStart(2, "0");
}

function getTodayBlocks() {
    const day = DAYS[typeof getTodayIndex === "function" ? getTodayIndex() : data.currentDay];
    return { day, list: (data.schedules && data.schedules[day]) || [] };
}

function findCurrentBlock() {
    const { list } = getTodayBlocks();
    const now = minutesNow();
    let current = null, currentIdx = -1, next = null, nextIdx = -1;
    list.forEach((t, i) => {
        if (!t || t.isSleep || t.completed || t.skipped) return;
        const s = timeToMinutes(t.start), e = timeToMinutes(t.end);
        if (e <= s) return;
        if (now >= s && now < e) { current = t; currentIdx = i; }
        else if (s > now && nextIdx < 0) { next = t; nextIdx = i; }
    });
    return { current, currentIdx, next, nextIdx, now };
}

function ensureTodayLiveBar() {
    let bar = document.getElementById("today-live-bar");
    if (bar) return bar;
    bar = document.createElement("div");
    bar.id = "today-live-bar";
    bar.className = "today-live-bar";
    bar.innerHTML = `
      <div class="tlb-label"><span id="tlb-title">Today Mode</span><span class="tlb-sub" id="tlb-sub"></span></div>
      <button type="button" id="tlb-done">Done</button>
      <button type="button" class="secondary" id="tlb-snooze">Snooze 10m</button>
      <button type="button" class="secondary" id="tlb-skip">Skip</button>
      <button type="button" class="secondary" id="tlb-lock">Focus lock</button>
      <button type="button" class="secondary" id="tlb-recap">Recap</button>
      <button type="button" class="secondary" id="tlb-exit">Exit</button>`;
    const host = document.getElementById("task-container") || document.querySelector(".card") || document.body;
    host.parentNode.insertBefore(bar, host);
    bar.querySelector("#tlb-done").onclick = () => todayModeAction("done");
    bar.querySelector("#tlb-snooze").onclick = () => todayModeAction("snooze");
    bar.querySelector("#tlb-skip").onclick = () => todayModeAction("skip");
    bar.querySelector("#tlb-lock").onclick = () => toggleTodayFocusLock();
    bar.querySelector("#tlb-recap").onclick = () => showEndOfDayRecap(true);
    bar.querySelector("#tlb-exit").onclick = () => toggleTodayMode(false);
    return bar;
}

function ensureTodayLockOverlay() {
    let ov = document.getElementById("today-lock-overlay");
    if (ov) return ov;
    ov = document.createElement("div");
    ov.id = "today-lock-overlay";
    ov.className = "today-lock-overlay";
    let calm = false; try { if (typeof getAppSettings === "function" && getAppSettings().focusLockCalm) calm = true; else calm = localStorage.getItem("momento_focus_lock_calm") === "1"; } catch (e) { try { calm = localStorage.getItem("momento_focus_lock_calm") === "1"; } catch (e2) {} }
    if (calm) ov.classList.add("calm-bg");
    ov.innerHTML = `<div class="tlo-bg" aria-hidden="true"></div>
      <h2 id="tlo-title">Focus</h2><p id="tlo-sub"></p>
      <label class="tlo-calm-check"><input type="checkbox" id="tlo-calm" ${calm ? "checked" : ""}/> Calm background</label>
      <button type="button" id="tlo-done">Mark done</button>
      <button type="button" id="tlo-unlock" class="secondary" style="background:transparent;border:1px solid var(--accent-color);color:var(--text-color)">Unlock</button>`;
    document.body.appendChild(ov);
    ov.querySelector("#tlo-done").onclick = () => { todayModeAction("done"); toggleTodayFocusLock(false); };
    ov.querySelector("#tlo-unlock").onclick = () => toggleTodayFocusLock(false);
    const calmBox = ov.querySelector("#tlo-calm");
    if (calmBox) {
        calmBox.addEventListener("change", () => {
            ov.classList.toggle("calm-bg", !!calmBox.checked);
            try {
                if (typeof getAppSettings === "function" && typeof saveAppSettings === "function") {
                    const s = getAppSettings();
                    s.focusLockCalm = !!calmBox.checked;
                    saveAppSettings(s);
                } else {
                    localStorage.setItem("momento_focus_lock_calm", calmBox.checked ? "1" : "0");
                }
            } catch (e) {
                try { localStorage.setItem("momento_focus_lock_calm", calmBox.checked ? "1" : "0"); } catch (e2) {}
            }
        });
    }
    return ov;
}

function refreshTodayModeUi() {
    if (!_todayModeOn) return;
    const bar = ensureTodayLiveBar();
    bar.classList.add("show");
    const btn = document.getElementById("today-mode-btn");
    if (btn) btn.classList.add("on");
    const todayIdx = typeof getTodayIndex === "function" ? getTodayIndex() : 0;
    if (data.currentDay !== todayIdx) {
        data.currentDay = todayIdx;
        try { if (typeof renderDayTabs === "function") renderDayTabs(); } catch (e) {}
        try { if (typeof renderTasks === "function") renderTasks(); } catch (e) {}
    }
    const info = findCurrentBlock();
    const title = document.getElementById("tlb-title");
    const sub = document.getElementById("tlb-sub");
    if (info.current) {
        if (title) title.textContent = info.current.task || "Current block";
        if (sub) sub.textContent = (info.current.start || "") + " - " + (info.current.end || "") + " · in progress";
    } else if (info.next) {
        if (title) title.textContent = "Up next: " + (info.next.task || "Block");
        if (sub) sub.textContent = (info.next.start || "") + " - " + (info.next.end || "");
    } else {
        if (title) title.textContent = "Nothing left today";
        if (sub) sub.textContent = "Open recap when you are done";
    }
    try {
        document.querySelectorAll(".task-row").forEach((row) => row.classList.remove("active-now"));
        if (info.currentIdx >= 0) {
            const rows = document.querySelectorAll(".task-row");
            let visible = 0;
            const { list } = getTodayBlocks();
            list.forEach((t, i) => {
                if (t.isSleep) return;
                if (i === info.currentIdx && rows[visible]) rows[visible].classList.add("active-now");
                visible++;
            });
        }
    } catch (e) {}
    if (_todayLockOn && info.current) {
        const ov = ensureTodayLockOverlay();
        ov.classList.add("show");
        const h = document.getElementById("tlo-title");
        const p = document.getElementById("tlo-sub");
        if (h) h.textContent = info.current.task || "Focus";
        if (p) p.textContent = "You are in this block until " + (info.current.end || "") + ". Stay with it.";
    }
    maybeOfferRecovery();
}

function toggleTodayMode(force) {
    _todayModeOn = (force === true || force === false) ? force : !_todayModeOn;
    const bar = ensureTodayLiveBar();
    const btn = document.getElementById("today-mode-btn");
    if (!_todayModeOn) {
        bar.classList.remove("show");
        if (btn) btn.classList.remove("on");
        if (_todayTick) { clearInterval(_todayTick); _todayTick = null; }
        toggleTodayFocusLock(false);
        return;
    }
    if (btn) btn.classList.add("on");
    refreshTodayModeUi();
    if (_todayTick) clearInterval(_todayTick);
    _todayTick = setInterval(refreshTodayModeUi, 30000);
    if (typeof showToast === "function") showToast("Today Mode on", "info");
}

function todayModeAction(action) {
    const { day, list } = getTodayBlocks();
    const info = findCurrentBlock();
    let idx = info.currentIdx;
    if (idx < 0 && info.nextIdx >= 0 && action === "snooze") idx = info.nextIdx;
    if (idx < 0) {
        if (typeof showToast === "function") showToast("No active block right now", "info");
        return;
    }
    const task = list[idx];
    if (!task) return;
    if (action === "done") {
        task.completed = true;
        task.skipped = false;
        try {
            if (!task.isSleep && !task.xpAwarded && typeof awardXPForTask === "function") {
                awardXPForTask(task);
            }
        } catch (e) {}
        if (typeof showToast === "function") showToast("Done: " + (task.task || "block"), "success");
    } else if (action === "skip") {
        task.skipped = true;
        task.completed = false;
        if (typeof showToast === "function") showToast("Skipped: " + (task.task || "block"), "info");
    } else if (action === "snooze") {
        const shift = 10;
        const hardEnd = 22 * 60 + 30;
        let s = timeToMinutes(task.start) + shift;
        let e = timeToMinutes(task.end) + shift;
        if (e > hardEnd) {
            e = hardEnd;
            s = Math.max(minutesNow(), e - Math.max(10, timeToMinutes(task.end) - timeToMinutes(task.start)));
        }
        task.start = fromMinutesHM(s);
        task.end = fromMinutesHM(e);
        const ordered = list
            .map((b, i) => ({ b, i }))
            .filter(x => x.b && !x.b.isSleep && !x.b.completed && !x.b.skipped && x.i !== idx)
            .sort((a, c) => timeToMinutes(a.b.start) - timeToMinutes(c.b.start));
        let cursor = e + 5;
        ordered.forEach(({ b }) => {
            if (timeToMinutes(b.start) >= cursor && timeToMinutes(b.start) > e) return;
            if (isAnchorBlock(b)) return;
            const dur = Math.max(10, timeToMinutes(b.end) - timeToMinutes(b.start));
            let ns = Math.max(cursor, timeToMinutes(b.start) + shift);
            let ne = ns + dur;
            if (ne > hardEnd) {
                ne = hardEnd;
                ns = Math.max(cursor, ne - dur);
            }
            if (ne <= ns) return;
            b.start = fromMinutesHM(ns);
            b.end = fromMinutesHM(ne);
            cursor = ne + 5;
        });
        if (typeof showToast === "function") showToast("Snoozed 10 minutes (later blocks shifted)", "info");
    }
    saveData();
    try { renderTasks(); } catch (e) {}
    try { updateXPDisplay(); } catch (e) {}
    try { renderProgressTracker(); } catch (e) {}
    refreshTodayModeUi();
}

function toggleTodayFocusLock(force) {
    _todayLockOn = (force === true || force === false) ? force : !_todayLockOn;
    const ov = ensureTodayLockOverlay();
    if (!_todayLockOn) {
        ov.classList.remove("show");
        return;
    }
    const info = findCurrentBlock();
    if (!info.current) {
        _todayLockOn = false;
        if (typeof showToast === "function") showToast("No current block to lock onto", "info");
        return;
    }
    ov.classList.add("show");
    refreshTodayModeUi();
}

function showEndOfDayRecap(manual) {
    const { list } = getTodayBlocks();
    const work = list.filter(t => t && !t.isSleep);
    const done = work.filter(t => t.completed).length;
    const skipped = work.filter(t => t.skipped).length;
    const total = work.length || 1;
    const pct = Math.round((done / total) * 100);
    const missedNames = work.filter(t => !t.completed && !t.skipped).map(t => t.task || "Block");
    const protectedNames = work.filter(t => t.completed && isAnchorBlock(t)).map(t => t.task || "Block");
    let line = "You showed up for " + pct + "% of today's plan.";
    if (protectedNames.length) line = "You protected " + protectedNames.slice(0, 2).join(" & ") + ".";
    if (skipped || missedNames.length) {
        const slip = (missedNames[0] || (skipped ? "a few blocks" : ""));
        if (slip) line += " " + slip + " slipped.";
    }
    const msg = "Today: " + done + "/" + work.length + " done (" + pct + "% XP path).\n" + line;
    if (typeof showToast === "function") showToast(msg.replace(/\n/g, " "), "info");
    try {
        if (typeof appendMessage === "function") appendMessage(msg, "bot-msg");
    } catch (e) {}
    return { pct, done, total: work.length, line };
}

function countMissedFlexibleToday() {
    const { list } = getTodayBlocks();
    const now = minutesNow();
    let n = 0;
    list.forEach((t) => {
        if (!t || t.isSleep || t.completed || t.skipped) return;
        if (isAnchorBlock(t)) return;
        const e = timeToMinutes(t.end);
        if (e <= now) n++;
    });
    return n;
}

function buildRecoveryPreview() {
    const { day, list } = getTodayBlocks();
    const now = minutesNow();
    const remaining = [];
    list.forEach((t) => {
        if (!t || t.isSleep || t.completed || t.skipped) return;
        if (isAnchorBlock(t)) return;
        if (timeToMinutes(t.end) > now) return;
        remaining.push({ task: t.task || "Block", start: t.start, end: t.end, dur: Math.max(10, timeToMinutes(t.end) - timeToMinutes(t.start)) });
    });
    return { day, remaining, now };
}

function applyRecoveryPlan() {
    const dayIdx = (typeof getTodayIndex === "function") ? getTodayIndex() : data.currentDay;
    const day = DAYS[dayIdx];
    if (!day) return { ok: false, message: "No day." };
    const list = Array.isArray(data.schedules[day]) ? data.schedules[day].slice() : [];
    if (!list.length) return { ok: false, message: "Nothing scheduled today." };

    const nowM = minutesNow();
    const missed = [];
    const keep = [];

    list.forEach((t) => {
        if (!t) return;
        if (t.completed || t.skipped || t.isSleep || isAnchorBlock(t)) { keep.push(t); return; }
        if (timeToMinutes(t.end) <= nowM) { missed.push(Object.assign({}, t)); return; }
        keep.push(t);
    });

    if (!missed.length) {
        if (typeof showToast === "function") showToast("No missed blocks to recover.", "info");
        return { ok: false, message: "No missed blocks to recover." };
    }

    const occupied = keep
        .map((t) => ({ start: timeToMinutes(t.start), end: timeToMinutes(t.end) }))
        .filter((r) => r.end > r.start && r.end > nowM);

    function hitAt(start, end) {
        for (const o of occupied) {
            if (start < o.end && end > o.start) return o;
        }
        return null;
    }

    const dayEnd = 21 * 60 + 30;
    const placed = [];
    let cursor = nowM;
    if (cursor % 5 !== 0) cursor += (5 - (cursor % 5));

    missed.forEach((t) => {
        let dur = Math.max(10, timeToMinutes(t.end) - timeToMinutes(t.start));
        let start = Math.max(cursor, nowM);
        let end = start + dur;
        let guard = 0;
        while (guard++ < 40) {
            const hit = hitAt(start, end);
            if (!hit) break;
            start = hit.end + 5;
            end = start + dur;
        }
        const remaining = dayEnd - start;
        if (remaining >= 10 && end > dayEnd) {
            dur = remaining;
            end = dayEnd;
            start = end - dur;
            const hit = hitAt(start, end);
            if (hit) { start = hit.end + 5; end = Math.min(dayEnd, start + dur); }
        }
        if (end <= start) {
            start = Math.max(cursor, nowM);
            dur = Math.max(10, dur);
            end = start + dur;
        }
        t.start = minutesToTime(start);
        t.end = minutesToTime(end);
        t.completed = false;
        placed.push(t);
        occupied.push({ start, end });
        cursor = end + 5;
    });

    const next = keep.concat(placed);
    next.sort((a, b) => timeToMinutes(a.start) - timeToMinutes(b.start));
    data.schedules[day] = next;
    try { if (typeof saveData === "function") saveData(); } catch (e) {}
    try {
        if (data.currentDay !== dayIdx) data.currentDay = dayIdx;
        if (typeof renderCurrentDay === "function") renderCurrentDay();
        else if (typeof renderTasks === "function") renderTasks();
        if (typeof updateNextTask === "function") updateNextTask();
    } catch (e) {}
    return { ok: true, count: placed.length, message: "Recovery applied" };
}

function maybeOfferRecovery() {
    const dayKey = (new Date()).toISOString().slice(0, 10);
    if (_recoveryOfferedDay === dayKey) return;
    const missed = countMissedFlexibleToday();
    if (missed < 2) return;
    _recoveryOfferedDay = dayKey;
    showRecoveryModal();
}

function showRecoveryModal() {
    const prev = buildRecoveryPreview();
    if (!prev.remaining.length) return;
    let modal = document.getElementById("recovery-modal");
    if (!modal) {
        modal = document.createElement("div");
        modal.id = "recovery-modal";
        modal.className = "modal-overlay";
        modal.innerHTML = `<div class="modal-box recovery-modal">
          <div class="modal-header"><h3>Recovery plan</h3><button class="close-btn" id="recovery-close">✕</button></div>
          <div class="modal-body">
            <p>You are behind on a few flexible blocks. Momento can reshape the rest of today around fixed classes.</p>
            <div class="recovery-list" id="recovery-list"></div>
          </div>
          <div class="modal-footer">
            <button class="btn-cancel" id="recovery-cancel">Not now</button>
            <button class="btn-save-final" id="recovery-apply">Apply recovery</button>
          </div>
        </div>`;
        document.body.appendChild(modal);
        modal.querySelector("#recovery-close").onclick = () => modal.classList.add("hidden");
        modal.querySelector("#recovery-cancel").onclick = () => modal.classList.add("hidden");
        modal.querySelector("#recovery-apply").onclick = () => {
            modal.classList.add("hidden");
            const r = applyRecoveryPlan();
            if (r && r.ok) {
                if (typeof showToast === "function") {
                    showToast("Recovery applied — " + r.count + " missed block(s) moved to now", "success");
                }
            }
            try { renderTasks(); } catch (e) {}
            refreshTodayModeUi();
        };
    }
    const box = modal.querySelector("#recovery-list");
    if (box) {
        box.innerHTML = prev.remaining.slice(0, 8).map((b) =>
            "<div><strong>" + String(b.task).replace(/</g, "&lt;") + "</strong> · was " + b.start + "-" + b.end + " · will be refit after now</div>"
        ).join("");
    }
    modal.classList.remove("hidden");
}

try {
    document.addEventListener("DOMContentLoaded", function () {
        setTimeout(function () {
            try {
                if (typeof getTodayIndex === "function" && data && data.currentDay === getTodayIndex()) {
                    if (countMissedFlexibleToday() >= 2) maybeOfferRecovery();
                }
            } catch (e) {}
        }, 2500);
    });
} catch (e) {}



function isoDate(d) {
    const x = d || new Date();
    return x.getFullYear() + "-" + String(x.getMonth() + 1).padStart(2, "0") + "-" + String(x.getDate()).padStart(2, "0");
}

function isoWeekKey(d) {
    const date = d ? new Date(d) : new Date();
    const tmp = new Date(Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()));
    tmp.setUTCDate(tmp.getUTCDate() + 4 - (tmp.getUTCDay() || 7));
    const yearStart = new Date(Date.UTC(tmp.getUTCFullYear(), 0, 1));
    const week = Math.ceil((((tmp - yearStart) / 86400000) + 1) / 7);
    return tmp.getUTCFullYear() + "-W" + String(week).padStart(2, "0");
}

function endOfTodayMs() {
    const n = new Date();
    return new Date(n.getFullYear(), n.getMonth(), n.getDate(), 23, 59, 59, 999).getTime();
}

function endOfWeekMs() {
    const n = new Date();
    const day = n.getDay();
    const diff = day === 0 ? 0 : 7 - day;
    const end = new Date(n.getFullYear(), n.getMonth(), n.getDate() + diff, 23, 59, 59, 999);
    return end.getTime();
}

function questLevel() {
    try {
        return (typeof getLevelInfo === "function") ? (getLevelInfo(data.xp || 0).levelIndex || 1) : 1;
    } catch (e) { return 1; }
}

function questXpReward(kind, difficulty) {
    const lv = Math.max(1, questLevel());
    const d = Math.max(1, Math.min(3, difficulty || 1));
    const rankBand = 1 + Math.floor(lv / 5) * 0.15;
    if (kind === "daily") {
        const base = 16 + lv * 2.5 + d * 8;
        return Math.max(15, Math.min(140, Math.round(base * rankBand)));
    }
    const base = 50 + lv * 6.5 + d * 24;
    return Math.max(40, Math.min(420, Math.round(base * rankBand)));
}

const QUEST_KEY_CHANCE = {
    daily: { blocks: 0.40, any_block: 0.15, focus: 0.25, todos: 0.20 },
    weekly: { blocks: 0.60, focus: 0.45, todos: 0.35 }
};

const QUEST_TYPES = [
    { id: "blocks", label: "Time blocks", icon: "🗓️", color: "var(--quest-color-blocks, var(--accent-color))" },
    { id: "focus", label: "Focus sessions", icon: "🎯", color: "var(--quest-color-focus, var(--fx-tertiary))" },
    { id: "todos", label: "To-dos", icon: "✅", color: "var(--quest-color-todos, var(--fx-quaternary))" },
    { id: "any_block", label: "Showing up", icon: "✨", color: "var(--quest-color-any_block, var(--fx-secondary))" }
];

function rollQuestKeyReward(kind, type) {
    const table = QUEST_KEY_CHANCE[kind] || {};
    const chance = typeof table[type] === "number" ? table[type] : 0.2;
    if (Math.random() >= chance) return 0;
    return kind === "weekly" ? 3 : 1;
}

function ensureQuestStats() {
    if (!data.questStats || typeof data.questStats !== "object") data.questStats = {};
    QUEST_TYPES.forEach(t => {
        const s = data.questStats[t.id];
        if (!s || typeof s !== "object") data.questStats[t.id] = { offered: 0, claimed: 0, missed: 0 };
        else {
            s.offered = Number(s.offered) || 0;
            s.claimed = Number(s.claimed) || 0;
            s.missed = Number(s.missed) || 0;
        }
    });
    return data.questStats;
}

function questTypeStats() {
    const stats = ensureQuestStats();
    const quests = data.quests || {};
    const active = [].concat(quests.daily || [], quests.weekly || []).filter(Boolean);
    return QUEST_TYPES.map((t) => {
        const s = stats[t.id] || { offered: 0, claimed: 0, missed: 0 };
        const claimed = Number(s.claimed) || 0;
        const missed = Number(s.missed) || 0;
        /* A quest that is on the list, or was claimed, counts as offered even if
           the roll that handed it out was never counted. */
        const activeCount = active.filter((q) => q.type === t.id).length;
        const offered = Math.max(Number(s.offered) || 0, claimed, activeCount);
        const rate = offered > 0 ? claimed / offered : 0;
        return {
            id: t.id,
            label: t.label,
            icon: t.icon,
            color: t.color,
            offered: offered,
            claimed: claimed,
            missed: missed,
            rate: Math.max(0, Math.min(1, rate)),
            seen: offered > 0 || missed > 0
        };
    });
}

function weakestQuestTypes() {
    const stats = questTypeStats();
    return stats.slice().sort((a, b) => {
        if (a.seen !== b.seen) return a.seen ? 1 : -1;
        return a.rate - b.rate;
    });
}

function pickWeightedQuestTypes(pool, count, kind) {
    const ranked = weakestQuestTypes();
    const weightFor = (type) => {
        const info = ranked.find(r => r.id === type);
        if (!info) return 1;
        if (!info.seen) return 3.2;
        return 0.35 + (1 - info.rate) * 2.4;
    };
    const pickOne = (candidates) => {
        if (!candidates.length) return null;
        let total = 0;
        candidates.forEach(c => { total += weightFor(c.type); });
        if (total <= 0) return candidates[0];
        let roll = Math.random() * total;
        let idx = 0;
        for (; idx < candidates.length; idx++) {
            roll -= weightFor(candidates[idx].type);
            if (roll <= 0) break;
        }
        if (idx >= candidates.length) idx = candidates.length - 1;
        return candidates[idx];
    };

    const chosen = [];
    const bag = pool.slice();
    const usedTypes = new Set();

    ranked.forEach((info) => {
        if (chosen.length >= count) return;
        const picked = pickOne(bag.filter(c => c.type === info.id));
        if (!picked) return;
        chosen.push(picked);
        bag.splice(bag.indexOf(picked), 1);
        usedTypes.add(picked.type);
    });

    let guard = 0;
    while (chosen.length < count && bag.length && guard++ < 200) {
        const fresh = bag.filter(c => !usedTypes.has(c.type));
        const picked = pickOne(fresh.length ? fresh : bag);
        if (!picked) break;
        chosen.push(picked);
        bag.splice(bag.indexOf(picked), 1);
        usedTypes.add(picked.type);
    }
    return chosen;
}

function ensureQuestsState() {
    if (!data.quests || typeof data.quests !== "object") {
        data.quests = { daily: [], weekly: [], lastDailyRoll: "", lastWeeklyRoll: "" };
    }
    if (!Array.isArray(data.quests.daily)) data.quests.daily = [];
    if (!Array.isArray(data.quests.weekly)) data.quests.weekly = [];
    ensureQuestStats();
    rollQuestsIfNeeded();
    let changed = false;
    [].concat(data.quests.daily || [], data.quests.weekly || []).forEach((q) => {
        if (!q || q.keyReward !== undefined) return;
        q.keyReward = rollQuestKeyReward(q.kind, q.type);
        changed = true;
    });
    if (changed) { try { if (typeof saveData === "function") saveData(); } catch (e) {} }
    return data.quests;
}

function makeQuest(def) {
    return {
        id: def.id || (def.kind + "_" + def.type + "_" + Date.now() + "_" + Math.floor(Math.random() * 999)),
        kind: def.kind,
        type: def.type,
        title: def.title,
        desc: def.desc,
        target: def.target,
        progress: 0,
        xp: def.xp,
        keyReward: def.keyReward || 0,
        expiresAt: def.expiresAt,
        claimed: false,
        difficulty: def.difficulty || 1
    };
}

function pickDailyQuests(lv) {
    const expiresAt = endOfTodayMs();
    const pool = [
        { type: "blocks", title: "Clear the board", desc: "Complete time blocks on today's schedule.", target: Math.min(6, 2 + Math.floor(lv / 8)), difficulty: 1, keyChance: 0.3 },
        { type: "blocks", title: "Stay on track", desc: "Finish more blocks before the day ends.", target: Math.min(8, 3 + Math.floor(lv / 6)), difficulty: 2, keyChance: 0.4 },
        { type: "focus", title: "Deep pocket", desc: "Log focused minutes (Focus Mode sessions count).", target: Math.min(60, 15 + Math.floor(lv / 3) * 5), difficulty: 1, keyChance: 0.2 },
        { type: "focus", title: "Focus sprint", desc: "Stack real focus time today.", target: Math.min(90, 25 + Math.floor(lv / 2) * 5), difficulty: 2, keyChance: 0.3 },
        { type: "todos", title: "Tick the list", desc: "Complete to-dos today.", target: Math.min(4, 1 + Math.floor(lv / 10)), difficulty: 1, keyChance: 0.2 },
        { type: "any_block", title: "Show up", desc: "Complete at least one schedule block today.", target: 1, difficulty: 1, keyChance: 0.1 }
    ];
    const shuffled = pool.sort(() => Math.random() - 0.5);
    const chosen = pickWeightedQuestTypes(shuffled, 3, "daily");
    return chosen.map((c, i) => makeQuest({
        kind: "daily",
        type: c.type,
        title: c.title,
        desc: c.desc,
        target: c.target,
        xp: questXpReward("daily", c.difficulty),
        keyReward: rollQuestKeyReward("daily", c.type),
        expiresAt,
        difficulty: c.difficulty,
        id: "d_" + isoDate() + "_" + i + "_" + c.type
    }));
}

function pickWeeklyQuests(lv) {
    const expiresAt = endOfWeekMs();
    const pool = [
        { type: "blocks", title: "Week of work", desc: "Complete schedule blocks across the week.", target: Math.min(30, 10 + Math.floor(lv / 3)), difficulty: 2, keyChance: 0.5 },
        { type: "focus", title: "Focus arc", desc: "Accumulate focus minutes this week.", target: Math.min(300, 75 + lv * 8), difficulty: 2, keyChance: 0.4 },
        { type: "todos", title: "List closer", desc: "Complete to-dos this week.", target: Math.min(12, 4 + Math.floor(lv / 5)), difficulty: 1, keyChance: 0.3 },
        { type: "blocks", title: "Consistency grind", desc: "Push through a heavier block goal.", target: Math.min(40, 14 + Math.floor(lv / 2)), difficulty: 3, keyChance: 0.6 },
        { type: "focus", title: "Marathon mind", desc: "Serious focus hours across the week.", target: Math.min(400, 120 + lv * 10), difficulty: 3, keyChance: 0.5 }
    ];
    const shuffled = pool.sort(() => Math.random() - 0.5);
    const chosen = pickWeightedQuestTypes(shuffled, 2, "weekly");
    return chosen.map((c, i) => makeQuest({
        kind: "weekly",
        type: c.type,
        title: c.title,
        desc: c.desc,
        target: c.target,
        xp: questXpReward("weekly", c.difficulty),
        keyReward: rollQuestKeyReward("weekly", c.type),
        expiresAt,
        difficulty: c.difficulty,
        id: "w_" + isoWeekKey() + "_" + i + "_" + c.type
    }));
}

const QUEST_ROLL_LS_KEY = "Momento_quest_rolls_v1";

function getQuestRollMarkers() {
    try {
        const raw = localStorage.getItem(questRollKey());
        const j = raw ? JSON.parse(raw) : null;
        return (j && typeof j === "object") ? j : {};
    } catch (e) { return {}; }
}

function questRollKey() {
    return QUEST_ROLL_LS_KEY + "_" + (currentUser || "guest");
}

function setQuestRollMarker(kind, key) {
    try {
        const m = getQuestRollMarkers();
        m[kind] = key;
        localStorage.setItem(questRollKey(), JSON.stringify(m));
    } catch (e) {}
}

function effectiveQuestRollMarker(kind, profileKey) {
    const stored = getQuestRollMarkers()[kind] || "";
    if (!stored) return profileKey || "";
    if (!profileKey) return stored;
    return stored > profileKey ? stored : profileKey;
}

function rollQuestsIfNeeded() {
    try { rollQuestsCore(); } finally { try { syncScheduleQuestProgress(); } catch (e) {} }
}

function syncScheduleQuestProgress() {
    if (!data.quests) return;
    const blocks = (data.schedules && data.schedules[DAYS[getTodayIndex()]]) || [];
    const done = blocks.filter(b => b && b.completed && !b.isSleep).length;
    const now = Date.now();
    [].concat(data.quests.daily || [], data.quests.weekly || []).forEach(q => {
        if (!q || q.claimed || (q.type !== "blocks" && q.type !== "any_block")) return;
        if (q.expiresAt && q.expiresAt <= now) return;
        q.progress = Math.min(Number(q.target) || 0, done);
    });
}

function rollQuestsCore() {
    if (!data.quests) data.quests = { daily: [], weekly: [], lastDailyRoll: "", lastWeeklyRoll: "" };
    const today = isoDate();
    const week = isoWeekKey();
    const lv = questLevel();
    const now = Date.now();

    const expired = [].concat(data.quests.daily || [], data.quests.weekly || [])
        .filter(q => q && !q.claimed && Number(q.expiresAt) <= now);
    if (expired.length) countQuestsMissed(expired);

    data.quests.daily = (data.quests.daily || []).filter(q => q && Number(q.expiresAt) > now);
    data.quests.weekly = (data.quests.weekly || []).filter(q => q && Number(q.expiresAt) > now);

    const lastDaily = effectiveQuestRollMarker("daily", data.quests.lastDailyRoll);
    if (lastDaily !== today || !(data.quests.daily || []).length) {
        countQuestsMissed((data.quests.daily || []).filter(q => q && !q.claimed));
        data.quests.daily = pickDailyQuests(lv);
        data.quests.lastDailyRoll = today;
        setQuestRollMarker("daily", today);
        countQuestsOffered(data.quests.daily);
        try { if (typeof saveData === "function") saveData(); } catch (e) {}
    } else if (String(data.quests.lastDailyRoll || "") !== lastDaily) {
        data.quests.lastDailyRoll = lastDaily;
    }

    const lastWeekly = effectiveQuestRollMarker("weekly", data.quests.lastWeeklyRoll);
    if (lastWeekly !== week || !(data.quests.weekly || []).length) {
        countQuestsMissed((data.quests.weekly || []).filter(q => q && !q.claimed));
        data.quests.weekly = pickWeeklyQuests(lv);
        data.quests.lastWeeklyRoll = week;
        setQuestRollMarker("weekly", week);
        countQuestsOffered(data.quests.weekly);
        try { if (typeof saveData === "function") saveData(); } catch (e) {}
    } else if (String(data.quests.lastWeeklyRoll || "") !== lastWeekly) {
        data.quests.lastWeeklyRoll = lastWeekly;
    }
}

function countQuestsOffered(list) {
    try {
        const stats = ensureQuestStats();
        (list || []).forEach((q) => {
            if (!q || !q.type) return;
            if (!stats[q.type]) stats[q.type] = { offered: 0, claimed: 0, missed: 0 };
            stats[q.type].offered = (Number(stats[q.type].offered) || 0) + 1;
        });
    } catch (e) {}
}

function countQuestsMissed(list) {
    try {
        const stats = ensureQuestStats();
        (list || []).forEach((q) => {
            if (!q || !q.type) return;
            if (!stats[q.type]) stats[q.type] = { offered: 0, claimed: 0, missed: 0 };
            stats[q.type].missed = (Number(stats[q.type].missed) || 0) + 1;
        });
    } catch (e) {}
}

function allActiveQuests() {
    ensureQuestsState();
    return [].concat(data.quests.daily || [], data.quests.weekly || []);
}

function trackQuestProgress(type, amount) {
    amount = Number(amount) || 0;
    if (amount <= 0) return;
    ensureQuestsState();
    let changed = false;
    allActiveQuests().forEach((q) => {
        if (!q || q.claimed) return;
        if (q.expiresAt && q.expiresAt <= Date.now()) return;
        let match = false;
        if (type === "blocks" && (q.type === "blocks" || q.type === "any_block")) match = true;
        if (type === "focus" && q.type === "focus") match = true;
        if (type === "todos" && q.type === "todos") match = true;
        if (!match) return;
        const before = q.progress || 0;
        q.progress = Math.min(q.target, before + amount);
        if (q.progress !== before) changed = true;
    });
    if (changed) {
        saveData();
        updateQuestsBadge();
        try { renderQuestsPanelBody(); } catch (e) {}
    }
}

function claimQuest(id) {
    ensureQuestsState();
    const q = allActiveQuests().find(x => x.id === id);
    if (!q || q.claimed) return false;
    if ((q.progress || 0) < q.target) {
        if (typeof showToast === "function") showToast("Quest not finished yet", "info");
        return false;
    }
    q.claimed = true;
    let xp = Math.max(1, Math.round(q.xp || 0));
    const keyReward = Math.max(0, Math.round(q.keyReward || 0));
    try {
        const stats = ensureQuestStats();
        if (q.type) {
            if (!stats[q.type]) stats[q.type] = { offered: 0, claimed: 0, missed: 0 };
            stats[q.type].claimed = (Number(stats[q.type].claimed) || 0) + 1;
        }
    } catch (e) {}
    data.xp = (data.xp || 0) + xp;
    if (keyReward > 0) {
        data.crateKeys = (data.crateKeys || 0) + keyReward;
    }
    saveData();
    try {
        const info = getLevelInfo(data.xp || 0);
        if (typeof showXPPopup === "function") showXPPopup(xp, q.title || "Quest", info);
        updateXPDisplay();
        playRewardSound("complete");
    } catch (e) {}
    updateQuestsBadge();
    renderQuestsPanelBody();
    const keyMsg = keyReward > 0 ? " +" + keyReward + " 🔑" : "";
    if (typeof showToast === "function") showToast("Quest claimed +" + xp + " XP" + keyMsg, "success");
    return true;
}

function questExpiryLabel(q) {
    if (!q || !q.expiresAt) return "";
    const ms = q.expiresAt - Date.now();
    if (ms <= 0) return "Expired";
    const hours = ms / 3600000;
    if (q.kind === "daily" || hours <= 24) {
        if (hours < 1) return "Expires in under an hour";
        return "Expires today";
    }
    const days = Math.ceil(hours / 24);
    if (days === 1) return "Expires tomorrow";
    return "Expires in " + days + " days";
}

function claimableQuestCount() {
    return allActiveQuests().filter(q => !q.claimed && (q.progress || 0) >= q.target && q.expiresAt > Date.now()).length;
}

function updateQuestsBadge() {
    const badge = document.getElementById("quests-fab-badge");
    if (!badge) return;
    const n = claimableQuestCount();
    badge.textContent = String(n);
    badge.classList.toggle("show", n > 0);
}

function toggleQuestsPanel(force) {
    ensureQuestsState();
    let panel = document.getElementById("quests-panel");
    if (!panel) {
        panel = document.createElement("div");
        panel.id = "quests-panel";
        panel.className = "quests-panel";
        panel.setAttribute("role", "dialog");
        panel.setAttribute("aria-label", "Quests");
        panel.innerHTML = `<div class="quests-panel-scroll">
            <div class="quests-panel-header">
              <span class="qp-eyebrow">Daily & weekly goals</span>
              <div class="qp-title-row">
                <span class="qp-title">🎯 Quests</span>
                <button type="button" id="quests-panel-close" aria-label="Close quests">✕</button>
              </div>
            </div>
            <div class="qp-summary" id="qp-summary"></div>
            <div class="qp-patterns" id="qp-patterns"></div>
            <div class="quests-panel-body" id="quests-panel-body"></div>
          </div>`;
        document.body.appendChild(panel);
        panel.querySelector("#quests-panel-close").onclick = () => closeQuestsPanel();
        document.addEventListener("keydown", (e) => {
            if (e.key !== "Escape") return;
            if (panel.classList.contains("show")) closeQuestsPanel();
            const ov = document.getElementById("quest-detail-overlay");
            if (ov) ov.classList.remove("show");
        });
    }
    const open = force === true ? true : force === false ? false : !panel.classList.contains("show");
    setAppScreenState("quests-panel", open);
    if (open) {
        renderQuestsPanelBody();
        const closeBtn = panel.querySelector("#quests-panel-close");
        if (closeBtn) {
            try { closeBtn.focus({ preventScroll: true }); } catch (e) { try { closeBtn.focus(); } catch (e2) {} }
        }
    }
}

function closeQuestsPanel() {
    setAppScreenState("quests-panel", false);
}

function renderQuestSummary() {
    const box = document.getElementById("qp-summary");
    if (!box) return;
    const stats = questTypeStats();
    let offered = 0, claimed = 0;
    stats.forEach(s => { offered += s.offered; claimed += s.claimed; });
    const rate = offered > 0 ? Math.round((claimed / offered) * 100) : 0;
    const ready = claimableQuestCount();
    box.innerHTML =
        '<div class="qp-stat"><b>' + claimed + '</b><span>Claimed</span></div>' +
        '<div class="qp-stat"><b>' + rate + '%</b><span>Finish rate</span></div>' +
        '<div class="qp-stat"><b>' + ready + '</b><span>Ready now</span></div>';
}

function renderQuestPatterns() {
    const box = document.getElementById("qp-patterns");
    if (!box) return;
    const stats = questTypeStats();
    const seen = stats.filter(s => s.seen);
    const strong = seen.slice().sort((a, b) => b.rate - a.rate)[0];
    const weak = stats.slice().sort((a, b) => (a.seen ? a.rate : 2) - (b.seen ? b.rate : 2))[0];

    let note;
    if (!seen.length) {
        note = "🧭 Finish a few quests and Momento learns what you actually complete, then pushes the rest.";
    } else if (weak && !weak.seen) {
        note = "🧭 You haven't tried <strong>" + weak.label + "</strong> quests yet — they're coming up next.";
    } else if (strong && weak && strong.id !== weak.id) {
        note = "🧭 You're strong at <strong>" + strong.label + "</strong>, so more <strong>" + weak.label + "</strong> quests are coming.";
    } else {
        note = "🧭 Nice balance — Momento is mixing every quest type for you.";
    }

    const rows = stats.map(s => {
        const pct = Math.round(s.rate * 100);
        const w = s.seen ? pct : 0;
        const hint = s.seen
            ? s.label + ': ' + s.claimed + ' of ' + s.offered + ' quests claimed (' + pct + '%)' +
              (s.missed ? ' · ' + s.missed + ' ran out unclaimed' : '')
            : s.label + ': not tried yet';
        const detail = s.seen
            ? '<span class="qp-pattern-pct">' + pct + '%</span>' +
              '<span class="qp-pattern-detail">' + s.claimed + '✓ / ' + s.offered + '✗' + (s.missed ? ' · ' + s.missed + ' missed' : '') + '</span>'
            : '<span class="qp-pattern-pct">new</span>';
        return '<div class="qp-pattern-row" title="' + hint + '">' +
            '<span class="qp-pattern-icon">' + s.icon + '</span>' +
            '<span class="qp-pattern-name">' + s.label + '</span>' +
            '<span class="qp-pattern-track"><i style="width:' + w + '%;background:' + s.color + '"></i></span>' +
            detail +
        '</div>';
    }).join("");

    box.innerHTML =
        '<div class="qp-patterns-head"><span>📊 Your quest patterns</span><span class="fx-chip-soft">all-time</span></div>' +
        '<div class="qp-pattern-rows">' + rows + '</div>' +
        '<p class="qp-pattern-note">' + note + '</p>';
}

function renderQuestsPanelBody() {
    const body = document.getElementById("quests-panel-body");
    if (!body) return;
    ensureQuestsState();
    renderQuestSummary();
    renderQuestPatterns();
    const sections = [
        { label: "Daily", list: data.quests.daily || [] },
        { label: "Weekly", list: data.quests.weekly || [] }
    ];
    body.innerHTML = sections.map((sec) => {
        const cards = (sec.list || []).map((q) => {
            const pct = Math.min(100, Math.round(((q.progress || 0) / Math.max(1, q.target)) * 100));
            const ready = !q.claimed && (q.progress || 0) >= q.target;
            const cls = "quest-card" + (ready ? " ready" : "") + (q.claimed ? " claimed" : "");
            const keyIcon = q.keyReward > 0 ? ` <span class="quest-key-badge">+${q.keyReward} 🔑</span>` : "";
            const typeMeta = (QUEST_TYPES.find(t => t.id === q.type) || { icon: "📌" });
            return `<div class="${cls}" data-quest-id="${q.id}">
              <div class="quest-card-top">
                <div class="quest-card-title">${typeMeta.icon} ${String(q.title || "Quest").replace(/</g, "&lt;")}${keyIcon}</div>
                <div class="quest-card-xp">+${q.xp} XP</div>
              </div>
              <div class="quest-card-meta">${(q.progress || 0)}/${q.target} · ${questExpiryLabel(q)}${ready ? " · Ready to claim" : ""}${q.claimed ? " · Claimed" : ""}</div>
              <div class="quest-card-bar"><i style="width:${pct}%"></i></div>
            </div>`;
        }).join("");
        return `<div class="quest-section-label">${sec.label}</div>${cards || "<div class='quest-card-meta'>None active</div>"}`;
    }).join("");
    body.querySelectorAll("[data-quest-id]").forEach((el) => {
        el.addEventListener("click", () => openQuestDetail(el.getAttribute("data-quest-id")));
    });
    updateQuestsBadge();
}

function openQuestDetail(id) {
    ensureQuestsState();
    const q = allActiveQuests().find(x => x.id === id);
    if (!q) return;
    let ov = document.getElementById("quest-detail-overlay");
    if (!ov) {
        ov = document.createElement("div");
        ov.id = "quest-detail-overlay";
        ov.className = "quest-detail-overlay";
        ov.innerHTML = `<div class="quest-detail" id="quest-detail-box"></div>`;
        document.body.appendChild(ov);
        ov.addEventListener("click", (e) => { if (e.target === ov) ov.classList.remove("show"); });
    }
    const pct = Math.min(100, Math.round(((q.progress || 0) / Math.max(1, q.target)) * 100));
    const ready = !q.claimed && (q.progress || 0) >= q.target;
    const unit = q.type === "focus" ? "min" : (q.type === "todos" ? "to-dos" : "blocks");
    const keyReward = q.keyReward > 0 ? `+${q.keyReward} 🔑` : "";
    const box = ov.querySelector("#quest-detail-box");
    box.innerHTML = `
      <h3>${String(q.title || "Quest").replace(/</g, "&lt;")} ${keyReward}</h3>
      <div class="qd-desc">${String(q.desc || "").replace(/</g, "&lt;")}</div>
      <div class="qd-bar"><i style="width:${pct}%"></i></div>
      <div class="quest-card-meta">${q.progress || 0} / ${q.target} ${unit} (${pct}%)</div>
      <div class="qd-stats">
        <div class="qd-stat"><b>+${q.xp}</b><span>XP reward</span></div>
        <div class="qd-stat"><b>${q.keyReward > 0 ? "+" + q.keyReward + " 🔑" : "No keys"}</b><span>Key reward</span></div>
        <div class="qd-stat"><b>${q.kind === "weekly" ? "Weekly" : "Daily"}</b><span>Quest type</span></div>
        <div class="qd-stat"><b>${questExpiryLabel(q).replace("Expires ", "")}</b><span>Expiry</span></div>
      </div>
      <div class="quest-detail-actions">
        <button type="button" class="secondary" id="qd-close">Close</button>
        <button type="button" id="qd-claim" ${ready ? "" : "disabled style='opacity:0.5'"}>${q.claimed ? "Claimed" : (ready ? "Claim XP" : "In progress")}</button>
      </div>`;
    ov.classList.add("show");
    box.querySelector("#qd-close").onclick = () => ov.classList.remove("show");
    const claimBtn = box.querySelector("#qd-claim");
    if (claimBtn && ready && !q.claimed) {
        claimBtn.onclick = () => {
            claimQuest(q.id);
            ov.classList.remove("show");
        };
    }
}

try {
    document.addEventListener("DOMContentLoaded", function () {
        setTimeout(function () {
            try {
                ensureQuestsState();
                updateQuestsBadge();
                saveData();
            } catch (e) {}
        }, 800);
    });
} catch (e) {}


function currentBackupAccountId() {
    try {
        if (currentUser) return String(currentUser);
        const session = typeof getSession === "function" ? getSession() : null;
        if (session && session.username) return String(session.username);
    } catch (e) {}
    return "local";
}

const AUTO_BACKUP_LAST_KEY = "MOMENTO_AUTO_BACKUP_LAST";

function autoBackupUnitToDays(value, unit) {
    const n = Math.max(1, Number(value) || 1);
    if (unit === "weeks") return n * 7;
    if (unit === "months") return n * 30;
    return n;
}

function readAutoBackupSettings() {
    const s = getAppSettings();
    const intervalUnit = (s.autoBackupIntervalUnit === "weeks" || s.autoBackupIntervalUnit === "months")
        ? s.autoBackupIntervalUnit : "days";
    const retentionUnit = (s.autoBackupRetentionUnit === "weeks" || s.autoBackupRetentionUnit === "months")
        ? s.autoBackupRetentionUnit : "days";
    const intervalValue = Math.max(1, Number(s.autoBackupIntervalDays) || 7);
    const retentionValue = Math.max(1, Number(s.autoBackupRetentionDays) || 30);
    return {
        enabled: !!s.autoBackupEnabled,
        intervalValue,
        intervalUnit,
        retentionValue,
        retentionUnit,
        intervalDays: autoBackupUnitToDays(intervalValue, intervalUnit),
        retentionDays: autoBackupUnitToDays(retentionValue, retentionUnit)
    };
}

function readAutoBackupLastStamp(account) {
    try {
        const raw = localStorage.getItem(AUTO_BACKUP_LAST_KEY);
        if (!raw) return 0;
        const j = JSON.parse(raw);
        const t = j && j[account] ? Date.parse(j[account]) : 0;
        return isFinite(t) ? t : 0;
    } catch (e) {
        return 0;
    }
}

function writeAutoBackupLastStamp(account, isoOrMs) {
    try {
        const raw = localStorage.getItem(AUTO_BACKUP_LAST_KEY);
        const j = raw ? (JSON.parse(raw) || {}) : {};
        const d = isoOrMs instanceof Date ? isoOrMs : new Date(isoOrMs || Date.now());
        j[account] = isNaN(d.getTime()) ? new Date().toISOString() : d.toISOString();
        localStorage.setItem(AUTO_BACKUP_LAST_KEY, JSON.stringify(j));
    } catch (e) {}
}

function describeAutoBackupSchedule(cfg) {
    const unitWord = (n, u) => n + " " + (n === 1 ? u.replace(/s$/, "") : u);
    return {
        every: unitWord(cfg.intervalValue, cfg.intervalUnit),
        keep: unitWord(cfg.retentionValue, cfg.retentionUnit)
    };
}

function renderAutoBackupStatus() {
    const el = document.getElementById("auto-backup-status");
    if (!el) return;
    const cfg = readAutoBackupSettings();
    const account = currentBackupAccountId();
    if (!cfg.enabled) {
        el.textContent = "Automatic backups are off. Turn them on to protect your schedule.";
        return;
    }
    const words = describeAutoBackupSchedule(cfg);
    const last = readAutoBackupLastStamp(account);
    let lastText = "no automatic backup yet";
    if (last) {
        const mins = Math.floor((Date.now() - last) / 60000);
        if (mins < 60) lastText = "last one " + Math.max(0, mins) + " min ago";
        else if (mins < 1440) lastText = "last one " + Math.floor(mins / 60) + "h ago";
        else lastText = "last one " + Math.floor(mins / 1440) + " day(s) ago";
    }
    el.textContent = "Backs up every " + words.every + " · deletes backups older than "
        + words.keep + " · " + lastText + ".";
}

async function pruneOldBackups(cfg) {
    const api = window.electronAPI;
    if (!(api && typeof api.listBackups === "function" && typeof api.deleteBackup === "function")) {
        return { ok: false, removed: 0, reason: "desktop-only" };
    }
    const account = currentBackupAccountId();
    const r = await api.listBackups({ account });
    if (!r || !r.ok || !Array.isArray(r.items)) return { ok: false, removed: 0 };
    const cutoff = Date.now() - (cfg.retentionDays * 86400000);
    let removed = 0;
    for (const item of r.items) {
        const t = item && item.createdAt ? Date.parse(item.createdAt) : 0;
        if (!t || !isFinite(t)) continue;
        if (t >= cutoff) continue;
        try {
            const d = await api.deleteBackup({ account, file: item.file });
            if (d && d.ok) removed++;
        } catch (e) {}
    }
    return { ok: true, removed };
}

let _autoBackupRunning = false;

async function runAutoBackupNow(force) {
    const cfg = readAutoBackupSettings();
    if (!cfg.enabled && !force) return { skipped: true };
    if (_autoBackupRunning) return { skipped: true };
    const account = currentBackupAccountId();
    const last = readAutoBackupLastStamp(account);
    const dueAt = last + (cfg.intervalDays * 86400000);
    if (!force && last && Date.now() < dueAt) {
        return { skipped: true, nextDue: dueAt };
    }
    _autoBackupRunning = true;
    try {
        const name = "auto-" + new Date().toISOString().slice(0, 10);
        const api = window.electronAPI;
        if (api && typeof api.createBackup === "function") {
            const r = await api.createBackup({ account, name, data: data });
            if (!r || !r.ok) {
                if (force && typeof showToast === "function") {
                    showToast((r && r.error) || "Automatic backup failed", "warn");
                }
                return { ok: false, error: r && r.error };
            }
            writeAutoBackupLastStamp(account, new Date());
            let pruned = 0;
            try {
                const p = await pruneOldBackups(cfg);
                pruned = p.removed || 0;
            } catch (e) {}
            renderAutoBackupStatus();
            try { refreshBackupList(); } catch (e) {}
            if (force && typeof showToast === "function") {
                showToast("Backup saved" + (pruned ? " · removed " + pruned + " old backup(s)" : ""), "success");
            }
            return { ok: true, path: r.path, pruned };
        }
        if (force && typeof showToast === "function") {
            showToast("Automatic backups need the desktop app", "warn");
        }
        return { ok: false, reason: "no-desktop-api" };
    } finally {
        _autoBackupRunning = false;
    }
}

function scheduleAutoBackupTicker() {
    try {
        if (window._autoBackupTimer) clearInterval(window._autoBackupTimer);
    } catch (e) {}
    window._autoBackupTimer = setInterval(() => {
        try { runAutoBackupNow(false); } catch (e) {}
    }, 60 * 60 * 1000);
    try { runAutoBackupNow(false); } catch (e) {}
}

async function createDataRestorePoint() {
    const nameEl = document.getElementById("set-backup-name");
    const name = (nameEl && nameEl.value ? nameEl.value : "").trim() || ("restore-" + new Date().toISOString().slice(0, 10));
    const account = currentBackupAccountId();
    const api = window.electronAPI;
    if (api && typeof api.createBackup === "function") {
        const r = await api.createBackup({ account, name, data: data });
        if (r && r.ok) {
            if (typeof showToast === "function") showToast("Restore point saved for " + account, "success");
            if (nameEl) nameEl.value = "";
            refreshBackupList();
            return;
        }
        if (typeof showToast === "function") showToast((r && r.error) || "Backup failed", "warn");
        return;
    }
    try {
        const blob = new Blob([JSON.stringify({ momentoBackup: 1, account, name, createdAt: new Date().toISOString(), data }, null, 2)], { type: "application/json" });
        const a = document.createElement("a");
        a.href = URL.createObjectURL(blob);
        a.download = account + "__" + name.replace(/\s+/g, "-") + ".json";
        a.click();
        URL.revokeObjectURL(a.href);
        if (typeof showToast === "function") showToast("Backup downloaded (browser mode)", "info");
    } catch (e) {
        if (typeof showToast === "function") showToast("Could not create backup", "warn");
    }
}

async function refreshBackupList() {
    const box = document.getElementById("backup-list");
    if (!box) return;
    const account = currentBackupAccountId();
    const api = window.electronAPI;
    box.innerHTML = "<p class='app-settings-hint'>Loading backups for " + account + "…</p>";
    if (!(api && typeof api.listBackups === "function")) {
        box.innerHTML = "<p class='app-settings-hint'>Desktop app required to list folder backups. Browser mode only downloads files.</p>";
        return;
    }
    const r = await api.listBackups({ account });
    if (!r || !r.ok) {
        box.innerHTML = "<p class='app-settings-hint'>" + ((r && r.error) || "Could not list backups") + "</p>";
        return;
    }
    if (!r.items || !r.items.length) {
        box.innerHTML = "<p class='app-settings-hint'>No restore points yet for this account.</p>";
        return;
    }
    box.innerHTML = r.items.map((it) => {
        const when = it.createdAt ? String(it.createdAt).replace("T", " ").slice(0, 19) : "";
        return "<div class='backup-row'>" +
            "<div class='backup-row-main'><strong>" + String(it.name || "").replace(/</g, "&lt;") + "</strong>" +
            "<span class='app-settings-hint'>" + when + "</span></div>" +
            "<button type='button' class='app-settings-update-btn' data-backup-file='" + String(it.file).replace(/'/g, "") + "'>Restore</button></div>";
    }).join("");
    box.querySelectorAll("[data-backup-file]").forEach((btn) => {
        btn.onclick = () => restoreDataFromBackup(btn.getAttribute("data-backup-file"));
    });
}

async function restoreDataFromBackup(file) {
    const account = currentBackupAccountId();
    if (!confirm("Restore this backup for account \"" + account + "\"? Current data will be replaced.")) return;
    const api = window.electronAPI;
    if (!(api && typeof api.restoreBackup === "function")) {
        if (typeof showToast === "function") showToast("Restore requires the desktop app", "warn");
        return;
    }
    const r = await api.restoreBackup({ account, file });
    if (!r || !r.ok) {
        if (typeof showToast === "function") showToast((r && r.error) || "Restore failed", "warn");
        return;
    }
    if (sanitizeAccountCheck(r.account) !== sanitizeAccountCheck(account)) {
        if (typeof showToast === "function") showToast("Backup account mismatch, blocked", "warn");
        return;
    }
    try {
        if (typeof applyAppDataObject === "function") applyAppDataObject(r.data);
        else if (typeof applyProfileData === "function") applyProfileData(r.data);
        await saveData();
        try { renderTasks(); } catch (e) {}
        try { updateXPDisplay(); } catch (e) {}
        try { applySavedTheme(); } catch (e) {}
        try { renderTodos(); } catch (e) {}
        if (typeof showToast === "function") showToast("Restored \"" + (r.name || file) + "\"", "success");
    } catch (e) {
        if (typeof showToast === "function") showToast("Restore applied partially, reload Momento", "warn");
    }
}

function downloadBackupFile() {
    const account = currentBackupAccountId();
    const payload = {
        momentoBackup: 1,
        account: account,
        createdAt: new Date().toISOString(),
        data: data
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "momento-" + sanitizeAccountCheck(account) + "-" + new Date().toISOString().slice(0, 10) + ".json";
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    if (typeof showToast === "function") showToast("Backup file downloaded", "success");
}

function restoreFromBackupFile(input) {
    const file = input && input.files && input.files[0];
    if (input) input.value = "";
    if (!file) return;
    const reader = new FileReader();
    reader.onerror = () => { if (typeof showToast === "function") showToast("Could not read that file", "warn"); };
    reader.onload = async () => {
        let parsed;
        try { parsed = JSON.parse(String(reader.result)); }
        catch (e) { if (typeof showToast === "function") showToast("That file is not a Momento backup", "warn"); return; }
        const payload = (parsed && parsed.momentoBackup) ? parsed.data : parsed;
        if (!payload || typeof payload !== "object" || !isMeaningfulAppData(payload)) {
            if (typeof showToast === "function") showToast("That backup file has no Momento data in it", "warn");
            return;
        }
        if (!confirm("Restore this backup file? Current data on this device will be replaced.")) return;
        try {
            applyAppDataObject(Object.assign({}, payload, { savedAt: Date.now() }));
            syncBuiltInPresets();
            ensureDays();
            await saveData();
            try { flushRemoteSaveNow(); } catch (e) {}
            try { renderTasks(); } catch (e) {}
            try { updateXPDisplay(); } catch (e) {}
            try { applySavedTheme(); } catch (e) {}
            try { renderTodos(); } catch (e) {}
            if (typeof showToast === "function") showToast("Backup restored", "success");
        } catch (e) {
            console.error("[restore] failed", e);
            if (typeof showToast === "function") showToast("Restore failed, reload Momento", "warn");
        }
    };
    reader.readAsText(file);
}

function sanitizeAccountCheck(a) {
    return String(a || "local").toLowerCase().replace(/[^a-z0-9._-]+/g, "_").slice(0, 64) || "local";
}

const EMOJI_ICON_MAP = {
    "🔒": "lock",
    "✓": "check",
    "📅": "calendar_month",
    "✕": "close",
    "📚": "menu_book",
    "✅": "check_circle",
    "📋": "checklist",
    "📊": "bar_chart",
    "🗑": "delete",
    "❌": "cancel",
    "🎨": "palette",
    "🔑": "key",
    "🎮": "sports_esports",
    "🔥": "local_fire_department",
    "🔔": "notifications",
    "⛔": "block",
    "📦": "inventory_2",
    "⚡": "bolt",
    "🎯": "center_focus_strong",
    "🔁": "repeat",
    "🏃": "directions_run",
    "😴": "bedtime",
    "🗓": "calendar_month",
    "✨": "auto_awesome",
    "⭐": "star",
    "💾": "save",
    "⚠": "warning",
    "📌": "push_pin",
    "📝": "edit_note",
    "✦": "flare",
    "📡": "cell_tower",
    "🧭": "explore",
    "⬆": "arrow_upward",
    "⛶": "open_in_full",
    "☁": "cloud",
    "🍔": "lunch_dining",
    "📭": "outbox",
    "💪": "fitness_center",
    "🤖": "smart_toy",
    "🚶": "directions_walk",
    "➕": "add",
    "🎵": "music_note",
    "⬇": "arrow_downward",
    "🧩": "extension",
    "⚙": "settings",
    "🔕": "notifications_off",
    "☕": "local_cafe",
    "😌": "sentiment_satisfied",
    "📖": "auto_stories",
    "🔝": "trending_up",
    "🔄": "refresh",
    "🔍": "search",
    "📁": "folder",
    "♫": "music_note",
    "🕐": "schedule",
    "🌅": "wb_twilight",
    "🎁": "card_giftcard",
    "🎉": "celebration",
    "😬": "sentiment_dissatisfied",
    "✧": "flare",
    "🙂": "sentiment_satisfied",
    "📉": "trending_down",
    "🙈": "visibility_off",
    "👁": "visibility",
    "🚫": "do_not_disturb",
    "💻": "computer",
    "🏋": "fitness_center",
    "☀": "light_mode",
    "🚿": "shower",
    "🌙": "dark_mode",
    "🍳": "skillet",
    "🥗": "eco",
    "🍽": "restaurant",
    "✌": "volunteer_activism",
    "📍": "location_on",
    "🧹": "cleaning_services",
    "💬": "chat",
    "🤔": "psychology",
    "▶": "play_arrow",
    "⏸": "pause",
    "⏭": "skip_next",
    "◀": "arrow_back",
    "◄": "arrow_back",
    "‹": "chevron_left",
    "›": "chevron_right",
    "🌱": "eco",
    "🌿": "forest",
    "📈": "trending_up",
    "➖": "remove",
    "⏰": "timer",
    "💎": "diamond",
    "👑": "workspace_premium",
    "🔮": "auto_awesome"
};
const EMOJI_ICON_RE = new RegExp(
    "(" + Object.keys(EMOJI_ICON_MAP).map(function (e) {
        return e.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    }).join("|") + ")(?:\uFE0F)?",
    "g"
);

let _materialIconsReady = false;

function materialIconsAvailable() {
    try {
        if (!document.fonts || !document.fonts.check) return false;
        return document.fonts.check('24px "Material Symbols Rounded"');
    } catch (e) {
        return false;
    }
}

function loadMaterialFont() {
    try {
        if (!document.fonts || !document.fonts.load) return Promise.resolve(false);
        return document.fonts.load('24px "Material Symbols Rounded"')
            .then(function () { return materialIconsAvailable(); })
            .catch(function () { return false; });
    } catch (e) {
        return Promise.resolve(false);
    }
}

function makeMaterialIcon(name) {
    const span = document.createElement("span");
    span.className = "material-symbols-rounded";
    span.textContent = name;
    span.setAttribute("aria-hidden", "true");
    return span;
}

function replaceEmojiInTextNode(node) {
    if (!_materialIconsReady) return false;
    if (!node || node.nodeType !== 3) return false;
    const text = node.nodeValue;
    if (!text) return false;
    EMOJI_ICON_RE.lastIndex = 0;
    if (!EMOJI_ICON_RE.test(text)) return false;
    EMOJI_ICON_RE.lastIndex = 0;
    if (!node.parentNode) return false;
    const frag = document.createDocumentFragment();
    let last = 0;
    let m;
    let changed = false;
    while ((m = EMOJI_ICON_RE.exec(text)) !== null) {
        const name = EMOJI_ICON_MAP[m[1]];
        if (!name) continue;
        if (m.index > last) frag.appendChild(document.createTextNode(text.slice(last, m.index)));
        frag.appendChild(makeMaterialIcon(name));
        last = m.index + m[0].length;
        changed = true;
    }
    if (!changed) return false;
    if (last < text.length) frag.appendChild(document.createTextNode(text.slice(last)));
    try { node.parentNode.replaceChild(frag, node); } catch (e) {}
    return true;
}

function applyMaterialIcons(root) {
    if (!_materialIconsReady) return;
    const scope = root || document.body;
    if (!scope) return;
    if (scope.nodeType === 3) { replaceEmojiInTextNode(scope); return; }
    if (scope.nodeType === 1 && scope.classList && scope.classList.contains("material-symbols-rounded")) return;
    const walker = document.createTreeWalker(scope, NodeFilter.SHOW_TEXT, null);
    const nodes = [];
    while (walker.nextNode()) nodes.push(walker.currentNode);
    nodes.forEach(replaceEmojiInTextNode);
}

function startMaterialIcons() {
    const boot = function () {
        loadMaterialFont().then(function (loaded) {
            _materialIconsReady = loaded || materialIconsAvailable();
            if (!_materialIconsReady) {
                let tries = 0;
                const retry = function () {
                    if (++tries > 20) return;
                    loadMaterialFont().then(function (ok) {
                        _materialIconsReady = ok || materialIconsAvailable();
                        if (_materialIconsReady) {
                            applyMaterialIcons(document.body);
                            observeMaterialIcons();
                            return;
                        }
                        setTimeout(retry, 1000);
                    });
                };
                setTimeout(retry, 500);
                return;
            }
            applyMaterialIcons(document.body);
            observeMaterialIcons();
        });
    };
    if (document.fonts && document.fonts.ready && typeof document.fonts.ready.then === "function") {
        document.fonts.ready.then(boot).catch(boot);
    } else {
        setTimeout(boot, 600);
    }
}

let _materialIconObserver = null;
function observeMaterialIcons() {
    if (_materialIconObserver || !_materialIconsReady) return;
    try {
        _materialIconObserver = new MutationObserver(function (mutations) {
            if (!_materialIconsReady) return;
            mutations.forEach(function (mut) {
                mut.addedNodes.forEach(function (node) {
                    if (node.nodeType === 3) replaceEmojiInTextNode(node);
                    else if (node.nodeType === 1) applyMaterialIcons(node);
                });
            });
        });
        _materialIconObserver.observe(document.body, { childList: true, subtree: true });
    } catch (e) {}
}

const FX_EMOJI_RE = /(\p{Extended_Pictographic}(?:\uFE0F|\u200D\p{Extended_Pictographic}|[\u{1F3FB}-\u{1F3FF}])*)/gu;
const FX_EMOJI_HAS_RE = /\p{Extended_Pictographic}/u;

function fxEmojiNeedsRescue(el) {
    if (!el || el.nodeType !== 1) return false;
    if (el.closest(".fx-emoji")) return false;
    let cs;
    try { cs = getComputedStyle(el); } catch (e) { return false; }
    const fill = cs.webkitTextFillColor || cs.getPropertyValue("-webkit-text-fill-color") || "";
    const color = cs.color || "";
    const transparent = /rgba\(0,\s*0,\s*0,\s*0\)/.test(fill) || /rgba\(0,\s*0,\s*0,\s*0\)/.test(color);
    const clip = (cs.webkitBackgroundClip || cs.backgroundClip || "") === "text";
    return transparent || clip;
}

function rescueEmojiGlyphs(root) {
    const scope = root || document.body;
    if (!scope || !scope.querySelectorAll) return;
    let walker;
    try {
        walker = document.createTreeWalker(scope, NodeFilter.SHOW_TEXT, {
            acceptNode: function (node) {
                if (!node.nodeValue || !FX_EMOJI_HAS_RE.test(node.nodeValue)) return NodeFilter.FILTER_REJECT;
                if (!fxEmojiNeedsRescue(node.parentElement)) return NodeFilter.FILTER_REJECT;
                return NodeFilter.FILTER_ACCEPT;
            }
        });
    } catch (e) { return; }
    const nodes = [];
    while (walker.nextNode()) nodes.push(walker.currentNode);
    nodes.forEach(function (node) {
        const text = node.nodeValue;
        const frag = document.createDocumentFragment();
        let last = 0, m;
        FX_EMOJI_RE.lastIndex = 0;
        while ((m = FX_EMOJI_RE.exec(text)) !== null) {
            if (m.index > last) frag.appendChild(document.createTextNode(text.slice(last, m.index)));
            const span = document.createElement("span");
            span.className = "fx-emoji";
            span.textContent = m[0];
            frag.appendChild(span);
            last = m.index + m[0].length;
        }
        if (last < text.length) frag.appendChild(document.createTextNode(text.slice(last)));
        try { node.parentNode.replaceChild(frag, node); } catch (e) {}
    });
}

let _emojiObserver = null;
let _emojiRescueScheduled = false;
let _emojiPending = new Set();
function scheduleEmojiRescue(mutations) {
    (mutations || []).forEach(function (m) {
        if (m.type === "childList") {
            m.addedNodes.forEach(function (n) {
                if (n.nodeType === 1) _emojiPending.add(n);
                else if (n.nodeType === 3 && n.parentElement) _emojiPending.add(n.parentElement);
            });
        } else if (m.target) {
            const el = m.target.nodeType === 1 ? m.target : m.target.parentElement;
            if (el) _emojiPending.add(el);
        }
    });
    if (_emojiRescueScheduled || !_emojiPending.size) return;
    _emojiRescueScheduled = true;
    setTimeout(function () {
        _emojiRescueScheduled = false;
        const list = Array.from(_emojiPending);
        _emojiPending.clear();
        list.forEach(function (el) { if (el.isConnected) rescueEmojiGlyphs(el); });
    }, 60);
}
function observeEmojiGlyphs() {
    if (_emojiObserver || !document.body) return;
    try {
        _emojiObserver = new MutationObserver(scheduleEmojiRescue);
        _emojiObserver.observe(document.body, { childList: true, subtree: true, characterData: true });
    } catch (e) {}
}


let _fxSelectOpen = null;

function fxEscapeHtml(s) {
    const ENT = {
        "&": "&" + "amp;",
        "<": "&" + "lt;",
        ">": "&" + "gt;",
        '"': "&" + "quot;",
        "'": "&" + "#39;"
    };
    return String(s == null ? "" : s).replace(/[&<>"']/g, function (ch) { return ENT[ch]; });
}

function enhanceSelect(sel) {
    if (!sel || sel.dataset.fxSelect === "1") return null;
    const parent = sel.parentNode;
    if (!parent) return null;
    sel.dataset.fxSelect = "1";

    const wrap = document.createElement("div");
    wrap.className = "fx-select";
    parent.insertBefore(wrap, sel);
    wrap.appendChild(sel);

    const trigger = document.createElement("button");
    trigger.type = "button";
    trigger.className = "fx-select-trigger";
    trigger.setAttribute("aria-haspopup", "listbox");
    trigger.setAttribute("aria-expanded", "false");
    trigger.innerHTML = `<span class="fx-select-value"></span><span class="fx-select-caret"></span>`;
    wrap.appendChild(trigger);

    const menu = document.createElement("div");
    menu.className = "fx-select-menu";
    menu.setAttribute("role", "listbox");
    document.body.appendChild(menu);

    const state = { sel, wrap, trigger, menu, open: false };
    wrap._fxState = state;

    const currentLabel = () => {
        const opt = sel.options[sel.selectedIndex];
        if (opt && opt.value !== "") return opt.textContent;
        if (opt) return opt.textContent;
        return sel.getAttribute("data-placeholder") || "Select…";
    };

    const sync = () => {
        const label = trigger.querySelector(".fx-select-value");
        if (label) label.textContent = currentLabel();
        const disabled = !!sel.disabled;
        trigger.disabled = disabled;
        trigger.classList.toggle("is-disabled", disabled);
        const opts = Array.from(sel.options);
        if (!opts.length) {
            menu.innerHTML = `<div class="fx-select-empty">No options</div>`;
            menu.dataset.fxSig = "";
            return;
        }
        const sig = opts.map(o => `${o.value}|${o.textContent}|${o.selected ? 1 : 0}|${o.disabled ? 1 : 0}`).join("~");
        if (menu.dataset.fxSig === sig) {
            const buttons = menu.querySelectorAll(".fx-select-option");
            buttons.forEach((b, i) => {
                const o = opts[i];
                if (!o) return;
                b.classList.toggle("is-selected", !!o.selected);
                b.setAttribute("aria-selected", o.selected ? "true" : "false");
            });
            return;
        }
        menu.dataset.fxSig = sig;
        menu.innerHTML = opts.map((o, i) => `
            <button type="button"
                    class="fx-select-option${o.selected ? " is-selected" : ""}${o.disabled ? " is-disabled" : ""}"
                    role="option" aria-selected="${o.selected ? "true" : "false"}"
                    data-value="${fxEscapeHtml(o.value)}" data-index="${i}">
                <span class="fx-select-option-text">${fxEscapeHtml(o.textContent)}</span>
                <span class="fx-select-check">✓</span>
            </button>`).join("");
    };

    const place = () => {
        const r = trigger.getBoundingClientRect();
        if (!r.width) return;
        const vw = window.innerWidth || 1264;
        const vh = window.innerHeight || 800;
        const margin = 10;
        menu.style.width = r.width + "px";
        menu.style.minWidth = Math.max(r.width, 190) + "px";
        const mw = menu.offsetWidth || r.width;
        const mh = menu.offsetHeight || 220;

        let left = r.left;
        if (left + mw > vw - margin) left = vw - margin - mw;
        if (left < margin) left = margin;
        menu.style.left = Math.round(left) + "px";

        let top = r.bottom + 8;
        let up = false;
        if (top + mh > vh - margin) {
            top = r.top - mh - 10;
            up = true;
            if (top < margin) {
                top = Math.max(margin, vh - margin - mh);
                up = false;
            }
        }
        menu.style.top = Math.round(top) + "px";
        menu.classList.toggle("is-up", up);
    };

    const close = () => {
        if (!state.open) return;
        state.open = false;
        menu.classList.remove("is-open");
        trigger.setAttribute("aria-expanded", "false");
        wrap.classList.remove("is-open");
        if (_fxSelectOpen === state) _fxSelectOpen = null;
        if (state.inSidebar) {
            try { _sidebarMenuRect = menu.getBoundingClientRect(); } catch (e) {}
        }
        setTimeout(() => { if (!state.open) menu.classList.remove("is-visible"); }, 160);
    };

    const open = () => {
        if (state.open || sel.disabled) return;
        if (_fxSelectOpen && _fxSelectOpen !== state) _fxSelectOpen.hide();
        state.open = true;
        _fxSelectOpen = state;
        if (sel.closest(".preset-sidebar")) {
            state.inSidebar = true;
            menu.dataset.fxOwner = "sidebar";
            document.body.classList.add("fx-select-in-sidebar");
        }
        sync();
        document.querySelectorAll(".fx-select-menu.is-visible").forEach(m => {
            if (m !== menu) m.classList.remove("is-visible", "is-open");
        });
        menu.classList.add("is-visible");
        trigger.setAttribute("aria-expanded", "true");
        wrap.classList.add("is-open");
        requestAnimationFrame(() => {
            place();
            menu.classList.add("is-open");
            if (state.inSidebar) {
                try { _sidebarMenuRect = menu.getBoundingClientRect(); } catch (e) {}
            }
            updateSidebarPin();
            const sel2 = menu.querySelector(".fx-select-option.is-selected") ||
                         menu.querySelector(".fx-select-option");
            if (sel2 && sel2.scrollIntoView) {
                try { sel2.scrollIntoView({ block: "nearest" }); } catch (e) {}
            }
        });
        setTimeout(() => {
            if (!state.open) return;
            place();
            if (state.inSidebar) {
                try { _sidebarMenuRect = menu.getBoundingClientRect(); } catch (e) {}
            }
            updateSidebarPin();
        }, 420);
    };

    state.show = open;
    state.hide = close;

    trigger.addEventListener("click", (e) => {
        e.stopPropagation();
        if (state.open) close(); else open();
    });

    trigger.addEventListener("keydown", (e) => {
        if (e.key === "ArrowDown" || e.key === "Enter" || e.key === " ") {
            e.preventDefault();
            if (!state.open) open();
        } else if (e.key === "Escape" && state.open) {
            e.preventDefault();
            close();
        }
    });

    menu.addEventListener("click", (e) => {
        const opt = e.target.closest(".fx-select-option");
        if (!opt || opt.classList.contains("is-disabled")) return;
        e.stopPropagation();
        const value = opt.getAttribute("data-value");
        const index = parseInt(opt.getAttribute("data-index"), 10);
        close();
        if (!isNaN(index) && sel.options[index]) {
            sel.selectedIndex = index;
        } else {
            sel.value = value;
        }
        sel.dispatchEvent(new Event("input", { bubbles: true }));
        sel.dispatchEvent(new Event("change", { bubbles: true }));
        sync();
    });

    menu.addEventListener("keydown", (e) => {
        const items = Array.from(menu.querySelectorAll(".fx-select-option:not(.is-disabled)"));
        if (!items.length) return;
        const cur = items.findIndex(i => i.classList.contains("is-focus"));
        if (e.key === "ArrowDown" || e.key === "ArrowUp") {
            e.preventDefault();
            const next = e.key === "ArrowDown"
                ? Math.min(items.length - 1, cur + 1)
                : Math.max(0, cur <= 0 ? 0 : cur - 1);
            items.forEach(i => i.classList.remove("is-focus"));
            items[next].classList.add("is-focus");
            items[next].scrollIntoView({ block: "nearest" });
        } else if (e.key === "Enter") {
            e.preventDefault();
            (items[cur >= 0 ? cur : 0]).click();
        } else if (e.key === "Escape") {
            e.preventDefault();
            close();
            trigger.focus();
        }
    });

    sel.addEventListener("change", sync);
    try {
        const mo = new MutationObserver(() => sync());
        mo.observe(sel, { childList: true, subtree: true, attributes: true, attributeFilter: ["selected", "disabled"] });
    } catch (e) {}

    sync();
    return state;
}

function enhanceAllSelects(root) {
    const scope = root || document;
    try {
        scope.querySelectorAll("select").forEach(s => enhanceSelect(s));
    } catch (e) {}
}

try {
    document.addEventListener("click", (e) => {
        if (!_fxSelectOpen) return;
        const st = _fxSelectOpen;
        if (st.menu && st.menu.contains(e.target)) return;
        if (st.wrap && st.wrap.contains(e.target)) return;
        st.hide();
    });
    window.addEventListener("resize", () => { if (_fxSelectOpen) _fxSelectOpen.hide(); });
    window.addEventListener("resize", () => {
        const el = document.getElementById("tutorial-overlay");
        if (el && !el.classList.contains("hidden")) {
            try { positionTutorialSpotlight(getTutorialView(TUTORIAL_STEPS[_tutorialIndex] || {})); } catch (e) {}
        }
    });
    window.addEventListener("scroll", () => { if (_fxSelectOpen) _fxSelectOpen.hide(); }, true);
    document.addEventListener("keydown", (e) => {
        if (e.key === "Escape" && _fxSelectOpen) {
            const st = _fxSelectOpen;
            st.hide();
            try { st.trigger.focus(); } catch (e2) {}
        }
    });
} catch (e) {}

let _lastPointer = null;
let _sidebarMenuRect = null;
let _sidebarPinTimer = 0;
let _sidebarPinRaf = 0;

function _pointerIn(r) {
    if (!_lastPointer || !r) return false;
    return _lastPointer.x >= r.left && _lastPointer.x <= r.right &&
           _lastPointer.y >= r.top && _lastPointer.y <= r.bottom;
}

function _pointerOverSidebar() {
    const sidebar = document.getElementById("preset-sidebar");
    if (!sidebar) return false;
    const visibleMenu = document.querySelector(".fx-select-menu.is-visible");
    if (_lastPointer) {
        try {
            const el = document.elementFromPoint(_lastPointer.x, _lastPointer.y);
            if (el) {
                if (sidebar.contains(el) || el === sidebar) return true;
                if (visibleMenu && visibleMenu.contains(el)) return true;
            }
        } catch (e) {}
    }
    if (visibleMenu && visibleMenu.dataset.fxOwner === "sidebar") {
        try { if (visibleMenu.matches(":hover")) return true; } catch (e) {}
    }
    return false;
}

function updateSidebarPin() {
    if (_pointerOverSidebar()) {
        document.body.classList.add("fx-select-in-sidebar");
        if (_sidebarPinTimer) { clearTimeout(_sidebarPinTimer); _sidebarPinTimer = 0; }
        return;
    }
    if (_sidebarPinTimer) return;
    _sidebarPinTimer = setTimeout(() => {
        _sidebarPinTimer = 0;
        if (!_pointerOverSidebar()) {
            document.body.classList.remove("fx-select-in-sidebar");
            _sidebarMenuRect = null;
        }
    }, 280);
}

try {
    document.addEventListener("pointermove", (e) => {
        _lastPointer = { x: e.clientX, y: e.clientY };
        if (_sidebarPinRaf) return;
        _sidebarPinRaf = requestAnimationFrame(() => {
            _sidebarPinRaf = 0;
            updateSidebarPin();
        });
    }, { passive: true });
    document.addEventListener("pointerdown", (e) => {
        _lastPointer = { x: e.clientX, y: e.clientY };
        updateSidebarPin();
    }, { passive: true });
    const sb = document.getElementById("preset-sidebar");
    if (sb) {
        sb.addEventListener("mouseenter", updateSidebarPin);
        sb.addEventListener("mouseleave", updateSidebarPin);
    }
} catch (e) {}

try {
    if (document.readyState === "loading") {
        document.addEventListener("DOMContentLoaded", () => {
            enhanceAllSelects(document);
            try {
                const mo = new MutationObserver((muts) => {
                    muts.forEach(m => m.addedNodes.forEach(n => {
                        if (n.nodeType !== 1) return;
                        if (n.tagName === "SELECT") enhanceSelect(n);
                        else enhanceAllSelects(n);
                    }));
                });
                mo.observe(document.body, { childList: true, subtree: true });
            } catch (e) {}
        });
    } else {
        enhanceAllSelects(document);
    }
} catch (e) {}

try {
    if (document.readyState === "loading") {
        document.addEventListener("DOMContentLoaded", function () {
            startMaterialIcons();
            rescueEmojiGlyphs(document.body);
            observeEmojiGlyphs();
        });
    } else {
        startMaterialIcons();
        rescueEmojiGlyphs(document.body);
        observeEmojiGlyphs();
    }
} catch (e) {}

/* ---- Account switching: move data between local and online accounts ---- */
const LOCAL_ACCOUNTS_KEY = "Momento_local_accounts";
const PENDING_MERGE_KEY = "Momento_pending_merge";
let _acctBusy = false;

function listLocalAccounts() {
    try {
        const list = JSON.parse(localStorage.getItem(LOCAL_ACCOUNTS_KEY) || "[]");
        return Array.isArray(list) ? list.filter((x) => typeof x === "string" && x) : [];
    } catch (e) { return []; }
}

function rememberLocalAccount(name) {
    if (!name) return;
    const list = listLocalAccounts();
    if (!list.includes(name)) {
        list.push(name);
        try { localStorage.setItem(LOCAL_ACCOUNTS_KEY, JSON.stringify(list)); } catch (e) {}
    }
}

function takePendingLocalMerge() {
    let raw = null;
    try { raw = localStorage.getItem(PENDING_MERGE_KEY); } catch (e) {}
    if (!raw) return null;
    try { localStorage.removeItem(PENDING_MERGE_KEY); } catch (e) {}
    try {
        const p = JSON.parse(raw);
        return p && p.data && typeof p.data === "object" ? p.data : null;
    } catch (e) { return null; }
}

async function signOutOfCloudLocally() {
    try {
        if (supabaseClient && supabaseClient.auth) await supabaseClient.auth.signOut({ scope: "local" });
    } catch (e) {}
}

/* Local to online: saves the local data, then signs in. When sign-in returns,
   applyProfileData merges the saved local data into the online account. */
async function startMergeLocalIntoOnline(provider) {
    if (_acctBusy) return;
    _acctBusy = true;
    try {
        try { await saveData(); } catch (e) {}
        const snapshot = JSON.parse(JSON.stringify(data));
        try {
            localStorage.setItem(PENDING_MERGE_KEY, JSON.stringify({ from: currentUser, savedAt: Date.now(), data: snapshot }));
        } catch (e) {
            showToast("Could not prepare the merge. Free up some space and try again.", "error");
            return;
        }
        setSession(null);
        if (provider === "discord") await supabaseSignInWithDiscord();
        else await supabaseSignInWithGoogle();
    } finally {
        _acctBusy = false;
    }
}

/* Online to local: signs in to a local account (or creates one), merges the
   online data into it, then switches the app to that local account. */
async function mergeOnlineIntoLocal(name, password, create) {
    const base = (MUSIC_API() || "http://127.0.0.1:8787").replace(/\/$/, "");
    const res = await fetch(base + (create ? "/api/auth/signup" : "/api/auth/login"), {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ username: name, password }),
        signal: AbortSignal.timeout(8000),
    });
    let body = null;
    try { body = await res.json(); } catch (e) {}
    if (!res.ok || !body || !body.token) {
        throw new Error((body && body.error) || "Could not sign in to that local account");
    }
    const localData = body.data && typeof body.data === "object" ? body.data : {};
    const onlineSnapshot = JSON.parse(JSON.stringify(data));
    const merged = mergeAppData(localData, onlineSnapshot);
    const put = await fetch(base + "/api/auth/data", {
        method: "PUT",
        headers: { "Content-Type": "application/json", Authorization: "Bearer " + body.token },
        body: JSON.stringify({ data: merged }),
        signal: AbortSignal.timeout(15000),
    });
    if (!put.ok) throw new Error("Could not save the merged data to that local account");
    rememberLocalAccount(name);
    setSession({ username: name, token: body.token, cloud: false, localFile: true });
    currentUser = name;
    _remoteReady = true;
    await signOutOfCloudLocally();
    location.reload();
}

function openAccountSwitcher() {
    document.getElementById("account-switch")?.remove();
    const overlay = document.createElement("div");
    overlay.id = "account-switch";
    overlay.className = "acct-switch-overlay";
    const online = !isLocalProfile();
    const pendingNow = (() => { try { return !!localStorage.getItem(PENDING_MERGE_KEY); } catch (e) { return false; } })();

    let body;
    if (!online) {
        body = `<h3>Move this account online</h3>
            <p>Sign in to the online account you want to use. Your local data will be merged into it.</p>
            <div class="acct-row"><button type="button" data-act="google">Continue with Google</button></div>
            <div class="acct-row"><button type="button" data-act="discord">Continue with Discord</button></div>`;
    } else {
        const names = listLocalAccounts();
        const rows = names.length
            ? names.map((n) => `<div class="acct-row"><strong>${fxEscapeHtml(n)}</strong><button type="button" data-act="pick" data-name="${fxEscapeHtml(n)}">Merge into this</button></div>`).join("")
            : `<p>No local accounts saved on this device yet.</p>`;
        body = `<h3>Move this account to a local account</h3>
            <p>Choose a local account to merge your online data into. You will sign in with its password.</p>
            ${rows}
            <div class="acct-row"><button type="button" data-act="create">+ Create a new local account</button></div>`;
    }
    overlay.innerHTML = `<div class="acct-switch-box">
            <button type="button" class="acct-close" data-act="close" aria-label="Close">✕</button>
            ${pendingNow ? '<p class="acct-note">A merge is waiting for you to finish signing in.</p>' : ""}
            ${body}
            <div class="acct-form" hidden></div>
        </div>`;
    document.body.appendChild(overlay);

    overlay.addEventListener("click", (e) => {
        if (e.target === overlay) { overlay.remove(); return; }
        const btn = e.target.closest("[data-act]");
        if (!btn) return;
        const act = btn.dataset.act;
        if (act === "close") overlay.remove();
        else if (act === "google" || act === "discord") startMergeLocalIntoOnline(act);
        else if (act === "pick" || act === "create") showAcctForm(overlay, act === "create", btn.dataset.name || "");
        else if (act === "submit") submitAcctForm(overlay);
    });
}

function showAcctForm(overlay, create, name) {
    const form = overlay.querySelector(".acct-form");
    form.hidden = false;
    form.dataset.create = create ? "1" : "0";
    form.innerHTML = `<p>${create ? "New local account" : "Local account " + fxEscapeHtml(name)}</p>
        <input id="acct-user" type="text" placeholder="Username" value="${fxEscapeHtml(name)}" ${create ? "" : "readonly"} autocomplete="username">
        <input id="acct-pass" type="password" placeholder="Password" autocomplete="current-password">
        <div class="acct-row"><button type="button" data-act="submit">Merge my online data</button></div>`;
    form.querySelector(create ? "#acct-user" : "#acct-pass").focus();
}

async function submitAcctForm(overlay) {
    if (_acctBusy) return;
    const form = overlay.querySelector(".acct-form");
    const create = form.dataset.create === "1";
    const name = (overlay.querySelector("#acct-user").value || "").trim().toLowerCase();
    const pass = overlay.querySelector("#acct-pass").value || "";
    if (!name || !pass) { showToast("Enter a username and password.", "error"); return; }
    _acctBusy = true;
    try {
        showToast("Merging your data...", "info");
        await mergeOnlineIntoLocal(name, pass, create);
    } catch (e) {
        showToast(String(e && e.message || e), "error");
    } finally {
        _acctBusy = false;
    }
}
