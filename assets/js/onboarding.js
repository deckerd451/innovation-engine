// Onboarding System
// Guides new users through profile completion

let onboardingState = {
  currentStep: 0,
  profile: null,
  totalSteps: 4
};

function showOnboarding(profile) {
  if (!profile?.id || !profile.user_id || profile.user_id !== window.currentAuthUser?.id) return;
  if (onboardingState.profile?.id === profile.id) return;
  closeEnrollment();
  onboardingState.profile = profile;
  onboardingState.draft = Object.fromEntries(["name", "bio", "skills", "interests"].map(key =>
    [key, Array.isArray(profile[key]) ? profile[key].join(", ") : profile[key] ?? ""]));
  onboardingState.currentStep = 0;
  
  const modal = createOnboardingModal();
  document.body.appendChild(modal);
  showOnboardingStep(0);
  modal.showModal();
  modal.oncancel = event => { event.preventDefault(); skipOnboarding(); };
}

function createOnboardingModal() {
  const modal = document.createElement('dialog');
  modal.style.color = 'white';
  modal.setAttribute('aria-label', 'Community profile');
  modal.id = 'onboarding-modal';
  modal.className = 'onboarding-modal';
  modal.innerHTML = `
    <div class="onboarding-content">
      <div class="onboarding-header">
        <h2>Welcome to CharlestonHacks!</h2>
        <div class="progress-bar">
          <div class="progress-fill" id="onboarding-progress"></div>
        </div>
        <p class="step-indicator">Step <span id="current-step">1</span> of ${onboardingState.totalSteps}</p>
      </div>
      <div class="onboarding-body" id="onboarding-body"></div>
      <p role="alert" id="onboarding-error"></p>
      <div class="onboarding-footer">
        <button id="onboarding-skip" class="btn-secondary">Skip for now</button>
        <div class="nav-buttons">
          <button id="onboarding-back" class="btn-secondary" style="display: none;">Back</button>
          <button id="onboarding-next" class="btn-primary">Next</button>
        </div>
      </div>
    </div>
  `;
  
  modal.querySelector('#onboarding-skip').onclick = skipOnboarding;
  modal.querySelector('#onboarding-back').onclick = () => navigateOnboarding(-1);
  modal.querySelector('#onboarding-next').onclick = () => navigateOnboarding(1);
  
  return modal;
}

function showOnboardingStep(step) {
  const body = document.getElementById('onboarding-body');
  const currentStepEl = document.getElementById('current-step');
  const progress = document.getElementById('onboarding-progress');
  const backBtn = document.getElementById('onboarding-back');
  const nextBtn = document.getElementById('onboarding-next');
  
  currentStepEl.textContent = step + 1;
  progress.style.width = `${((step + 1) / onboardingState.totalSteps) * 100}%`;
  backBtn.style.display = step > 0 ? 'block' : 'none';
  
  const steps = [
    createWelcomeStep,
    createProfileStep,
    createSkillsStep,
    createInterestsStep
  ];
  
  body.innerHTML = '';
  body.appendChild(steps[step]());
  for (const input of body.querySelectorAll("input, textarea")) {
    const key = input.id.slice("onboarding-".length);
    input.value = onboardingState.draft[key];
    input.oninput = () => { onboardingState.draft[key] = input.value; };
  }
  
  if (step === onboardingState.totalSteps - 1) {
    nextBtn.textContent = 'Complete';
  } else {
    nextBtn.textContent = 'Next';
  }
}

function createWelcomeStep() {
  const step = document.createElement('div');
  step.className = 'onboarding-step';
  step.innerHTML = `
    <div class="welcome-step">
      <i class="fas fa-rocket" style="font-size: 4rem; color: #00e0ff; margin-bottom: 1rem;"></i>
      <h3>Make Invisible Networks Visible</h3>
      <p>CharlestonHacks connects innovators, mentors, and collaborators through an interactive network visualization.</p>
      <div class="feature-list">
        <div class="feature-item">
          <i class="fas fa-users"></i>
          <span>Discover people with shared interests</span>
        </div>
        <div class="feature-item">
          <i class="fas fa-project-diagram"></i>
          <span>Visualize your network connections</span>
        </div>
        <div class="feature-item">
          <i class="fas fa-lightbulb"></i>
          <span>Collaborate on innovative projects</span>
        </div>
      </div>
    </div>
  `;
  return step;
}

function createProfileStep() {
  const step = document.createElement('div');
  step.className = 'onboarding-step';
  step.innerHTML = `
    <div class="profile-step">
      <h3>Tell us about yourself</h3>
      <p>Help others discover you by completing your profile.</p>
      <div class="form-group">
        <label>Display Name *</label>
        <input type="text" id="onboarding-name" placeholder="Your name" />
      </div>
      <div class="form-group">
        <label>Bio</label>
        <textarea id="onboarding-bio" placeholder="A brief description about yourself" rows="3"></textarea>
      </div>
    </div>
  `;
  return step;
}

function createSkillsStep() {
  const step = document.createElement('div');
  step.className = 'onboarding-step';
  step.innerHTML = `
    <div class="skills-step">
      <h3>What are your skills?</h3>
      <p>Add skills to help others find you for collaboration.</p>
      <div class="form-group">
        <label>Skills (comma-separated)</label>
        <input type="text" id="onboarding-skills" placeholder="e.g., JavaScript, Design, Marketing" />
      </div>
      <div class="skill-suggestions">
        <p>Popular skills:</p>
        <div class="skill-chips">
          ${['JavaScript', 'Python', 'Design', 'Marketing', 'Data Science', 'AI/ML'].map(skill => 
            `<button class="skill-chip" onclick="addSkillToInput('${skill}')">${skill}</button>`
          ).join('')}
        </div>
      </div>
    </div>
  `;
  return step;
}

function createInterestsStep() {
  const step = document.createElement('div');
  step.className = 'onboarding-step';
  step.innerHTML = `
    <div class="interests-step">
      <h3>What interests you?</h3>
      <p>Select topics you're passionate about to connect with like-minded people.</p>
      <div class="form-group">
        <label>Interests (comma-separated)</label>
        <input type="text" id="onboarding-interests" placeholder="e.g., AI, Healthcare, Education" />
      </div>
      <div class="interest-suggestions">
        <p>Popular interests:</p>
        <div class="interest-chips">
          ${['AI', 'Healthcare', 'Education', 'Sustainability', 'Fintech', 'IoT'].map(interest => 
            `<button class="interest-chip" onclick="addInterestToInput('${interest}')">${interest}</button>`
          ).join('')}
        </div>
      </div>
    </div>
  `;
  return step;
}

function navigateOnboarding(direction) {
  const newStep = onboardingState.currentStep + direction;
  
  if (newStep < 0) return;
  
  if (newStep >= onboardingState.totalSteps) {
    completeOnboarding();
    return;
  }
  
  onboardingState.currentStep = newStep;
  showOnboardingStep(newStep);
}

function closeEnrollment() {
  document.getElementById("onboarding-modal")?.remove();
  onboardingState.profile = onboardingState.draft = null;
}

// Enrollment is voluntary. Other IE activities stay available after Skip.
function resetEnrollment() {
  closeEnrollment();
  document.getElementById("open-enrollment")?.remove();
}

window.addEventListener("user-logged-out", resetEnrollment);
window.addEventListener("profile-loaded", ({ detail }) => {
  const profile = detail?.profile;
  if (detail?.user?.id !== window.currentAuthUser?.id) return;
  if (!profile?._needsOnboarding) {
    resetEnrollment();
    return;
  }
  if (!profile.user_id || profile.user_id !== detail.user.id) return;
  if (onboardingState.profile?.id === profile.id) return;
  resetEnrollment();
  const button = document.createElement("button");
  button.id = "open-enrollment";
  button.type = "button";
  button.textContent = "Complete community profile";
  button.style.cssText = "position:fixed;right:1rem;bottom:6rem;z-index:1000;padding:.75rem;border-radius:1rem;background:#0ef;color:#012";
  button.onclick = () => showOnboarding(profile);
  document.body.appendChild(button);
});

async function completeOnboarding() {
  const { profile, draft } = onboardingState;
  const user = window.currentAuthUser;
  if (!profile || !user || profile.user_id !== user.id) return;
  const errorBox = document.getElementById("onboarding-error");
  const items = text => text.split(",").map(s => s.trim()).filter(Boolean);
  const name = draft.name.trim();
  const skills = items(draft.skills);
  if (!name || !skills.length) {
    errorBox.textContent = !name ? "Enter your name." : "Enter at least one skill.";
    onboardingState.currentStep = name ? 2 : 1;
    showOnboardingStep(onboardingState.currentStep);
    return;
  }
  const modal = document.getElementById("onboarding-modal");
  modal.oncancel = event => event.preventDefault();
  const controls = modal.querySelectorAll("button, input, textarea");
  controls.forEach(control => { control.disabled = true; });
  const current = () => onboardingState.draft === draft && user.id === window.currentAuthUser?.id;
  try {
    const { data, error } = await window.supabase.from("community").update({
      name, bio: draft.bio.trim() || null, skills: skills.join(", "),
      interests: items(draft.interests), onboarding_completed: true, profile_completed: true
    }).eq("id", profile.id).eq("user_id", user.id)
      .select(window.BuildspaceProfileColumns.own).single();
    if (!current()) return;
    if (error || data?.id !== profile.id || data.user_id !== user.id ||
        !data.name?.trim() || !data.onboarding_completed || !data.profile_completed) {
      throw new Error("Incomplete profile");
    }
    resetEnrollment();
    window.currentUserProfile = data;
    window.dispatchEvent(new CustomEvent("profile-loaded", { detail: { user, profile: data } }));
  } catch {
    if (current()) errorBox.textContent = "Could not confirm completion. Check your details and try again.";
  } finally {
    controls.forEach(control => { control.disabled = false; });
    modal.oncancel = event => { event.preventDefault(); skipOnboarding(); };
  }
}

function skipOnboarding() {
  if (confirm('You can complete your profile later from the profile menu. Continue?')) {
    closeEnrollment();
  }
}

function addSkillToInput(skill) {
  const input = document.getElementById('onboarding-skills');
  const current = input.value.split(',').map(s => s.trim()).filter(Boolean);
  if (!current.includes(skill)) {
    current.push(skill);
    input.value = current.join(', ');
    input.dispatchEvent(new Event('input'));
  }
}

function addInterestToInput(interest) {
  const input = document.getElementById('onboarding-interests');
  const current = input.value.split(',').map(s => s.trim()).filter(Boolean);
  if (!current.includes(interest)) {
    current.push(interest);
    input.value = current.join(', ');
    input.dispatchEvent(new Event('input'));
  }
}

if (typeof window !== 'undefined') {
  window.showOnboarding = showOnboarding;
  window.addSkillToInput = addSkillToInput;
  window.addInterestToInput = addInterestToInput;
}
