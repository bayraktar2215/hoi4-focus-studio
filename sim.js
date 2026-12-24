// The rules behind the play tab: runs a focus tree, its events and decisions day by day.
// It knows nothing about the page, so the same file runs in the page, in a worker and in the tests.
//
// Scripts are compiled once into functions; a day then costs microseconds. Conditions have three
// answers: true, false and null for "cannot be known here" (the war of two other countries, say).
// Commands that are not simulated are collected in `missing`, never skipped silently.
(function (root) {
  'use strict';

  /* ---------------------------------------------------------------- scripts */

  const TOKEN = /#[^\n]*|"((?:[^"\\]|\\.)*)"|[{}]|[<>!=]=?|[^\s{}"=<>!#]+/g;
  const parsed = new Map();

  // `else` may stand inside its `if` or beside it. It is always kept inside.
  function joinElse(list) {
    let last = null;
    for (let i = 0; i < list.length; i++) {
      const e = list[i];
      if (last && (e.k === 'else' || e.k === 'else_if')) { last.v.push(e); list.splice(i--, 1); }
      else last = e.k === 'if' && Array.isArray(e.v) ? e : null;
    }
  }

  // The game does not mind capitals in its own words. These few are looked for by name all over this file.
  const JOINTS = { IF: 'if', ELSE: 'else', ELSE_IF: 'else_if', LIMIT: 'limit' };
  const joint = (key) => { const c = key.charCodeAt(0) | 32; return (c === 105 || c === 101 || c === 108) && key.length < 8 ? JOINTS[key.toUpperCase()] || key : key; };

  // A script becomes a list of { k: key, op, v: word or list }; a bare word in a list has no key.
  function parse(text) {
    text = String(text || '');
    const known = parsed.get(text);
    if (known) return known;
    const top = [], stack = [];
    let list = top, key = null, op = '', m;
    TOKEN.lastIndex = 0;
    const bare = () => { if (key !== null) list.push({ k: '', op: '', v: key }); key = null; op = ''; };
    while ((m = TOKEN.exec(text))) {
      const t = m[0], c = t.charCodeAt(0);
      if (c === 35) continue;
      if (c === 123) {
        const kids = [];
        list.push({ k: key === null ? '' : joint(key), op: op || '=', v: kids });
        stack.push(list); list = kids; key = null; op = '';
      } else if (c === 125) {
        bare();
        joinElse(list);
        if (stack.length) list = stack.pop();
      } else if (c === 60 || c === 61 || c === 62 || c === 33) {
        op = t === '==' ? '=' : t;
      } else {
        const word = m[1] === undefined ? t : m[1].replace(/\\(["\\])/g, '$1');
        if (op) { list.push({ k: key === null ? '' : key, op, v: word }); key = null; op = ''; }
        else { bare(); key = word; }
      }
    }
    bare();
    joinElse(list);
    while (stack.length) joinElse(stack.pop());  // a bracket is missing
    if (parsed.size > 20000) parsed.clear();
    parsed.set(text, top);
    return top;
  }

  const isList = Array.isArray;
  const find = (ast, k) => { if (isList(ast)) for (const e of ast) if (e.k === k) return e; return undefined; };
  const get = (ast, k, or) => { const e = find(ast, k); return e === undefined ? or : e.v; };
  const all = (ast, k) => (isList(ast) ? ast.filter(e => e.k === k) : []);
  const words = (v) => (isList(v) ? v.map(e => e.v).filter(w => !isList(w)) : [v]);
  const without = (ast, ...keys) => ast.filter(e => !keys.includes(e.k));
  const isNumber = (v) => typeof v === 'string' && /^-?(\d+\.?\d*|\.\d+)$/.test(v);
  function source(e) {
    const v = isList(e.v) ? `{ ${e.v.map(source).join(' ')} }` : /[\s{}#]/.test(e.v) || e.v === '' ? `"${e.v}"` : e.v;
    return e.k ? `${e.k} ${e.op} ${v}` : v;
  }

  // Commands of the script language that are not simulated here. What is in no list is most likely misspelt.
  // Modifiers that the engine reads somewhere, and moments (on_actions) that it calls. A test compares both with the code.
  const ACTING = new Set(`acclimatization_cold_climate_gain_factor acclimatization_hot_climate_gain_factor ai_desired_divisions_factor air_cas_present_factor air_training_xp_gain_factor can_master_build_for_us drift_defence_factor
    extra_trade_to_overlord_factor faction_influence_contribution_factor faction_subject_contribution_gain local_resource_gain_efficiency_per_infrastructure naval_invasion_penalty navy_max_range_factor
    opinion_gain_monthly opinion_gain_monthly_factor opinion_gain_monthly_same_ideology opinion_gain_monthly_same_ideology_factor overlord_trade_cost_factor peace_score_ratio_transferred_to_overlord
    research_sharing_per_country_bonus research_sharing_per_country_bonus_factor agency_upgrade_time ai_badass_factor ai_focus_aggressive_factor ai_focus_peaceful_factor ai_get_ally_desire_factor ai_join_ally_desire_factor air_accidents air_accidents_factor
    air_ace_generation_chance_factor air_agility_factor air_attack_factor air_bombing_targetting air_cas_efficiency air_close_air_support_org_damage_factor air_defence_factor air_detection air_escort_efficiency
    air_fuel_consumption_factor air_home_defence_factor air_intercept_efficiency air_interception_detect_factor air_maximum_speed_factor air_mission_efficiency air_nav_efficiency air_night_penalty
    air_range_factor air_strategic_bomber_bombing_factor air_strategic_bomber_defence_factor air_superiority_detect_factor air_superiority_efficiency air_weather_penalty amphibious_invasion
    amphibious_invasion_against amphibious_invasion_defence army_armor_speed_factor army_attack_against_major_factor army_attack_against_minor_factor army_attack_factor army_attack_speed_factor
    army_bonus_air_superiority_factor army_breakthrough_against_major_factor army_breakthrough_against_minor_factor army_claim_attack_factor army_claim_defence_factor army_core_attack_factor
    army_core_defence_factor army_defence_against_major_factor army_defence_against_minor_factor army_defence_factor army_experience_from_volunteers army_fuel_consumption_factor army_leader_start_level
    army_morale army_morale_factor army_non_core_attack_factor army_non_core_defence_factor army_org army_org_factor army_org_regain army_retreat_speed_factor army_speed_factor army_speed_factor_for_controller
    army_strength_factor attack_bonus_against attack_bonus_against_cores attrition attrition_for_controller autonomy_gain autonomy_gain_global_factor autonomy_gain_trade autonomy_gain_trade_factor
    autonomy_gain_warscore autonomy_gain_warscore_factor autonomy_manpower_share base_fuel_gain base_fuel_gain_factor breakthrough_bonus_against breakthrough_factor can_guarantee_other_ideologies
    cas_damage_reduction cic_to_overlord_factor cic_to_target_factor civilian_factory_use coastal_bunker_effectiveness_factor combat_width_factor command_power_gain command_power_gain_mult compliance_gain
    compliance_growth compliance_growth_on_our_occupied_states conscription conscription_factor consumer_goods_expected_value consumer_goods_factor conversion_cost_civ_to_mil_factor
    conversion_cost_mil_to_civ_factor convoy_escort_efficiency convoy_raiding_efficiency_factor convoy_retreat_speed coordination_bonus crypto_department_enabled crypto_strength decryption decryption_factor
    decryption_power decryption_power_factor defence defense_bonus_against defensive_war_stability_factor dig_in_speed dig_in_speed_factor encryption encryption_factor enemy_army_bonus_air_superiority_factor
    enemy_army_speed_factor enemy_attrition enemy_justify_war_goal_time enemy_local_supplies enemy_operative_capture_chance_factor enemy_operative_detection_chance enemy_operative_detection_chance_factor
    equipment_capture equipment_capture_factor exiled_government_weekly_manpower fighter_sortie_efficiency forced_surrender_limit foreign_subversive_activites fuel_cost fuel_gain fuel_gain_factor
    fuel_gain_factor_from_states fuel_gain_from_states generate_wargoal_tension global_building_slots global_building_slots_factor ground_attack_factor guarantee_cost guarantee_tension heat_attrition
    heat_attrition_factor industrial_capacity_dockyard industrial_capacity_factory industry_air_damage_factor industry_free_repair_factor industry_repair_factor initiative_factor intel_network_gain
    intel_network_gain_factor intelligence_agency_defense intelligence_operation_speed invasion_preparation join_faction_tension justify_war_goal_time justify_war_goal_when_in_major_war_time
    land_bunker_effectiveness_factor land_night_attack land_reinforce_rate legitimacy_daily legitimacy_gain_factor line_change_production_efficiency_factor local_building_slots local_building_slots_factor
    local_factories local_manpower local_non_core_manpower local_org_regain local_resources_factor local_supplies local_supplies_for_controller max_command_power max_command_power_mult max_dig_in
    max_dig_in_factor max_fuel max_fuel_building max_fuel_factor max_planning max_planning_factor max_surrender_limit_offset mic_to_overlord_factor mic_to_target_factor min_export monthly_population
    naval_coordination naval_critical_effect_factor naval_critical_score_chance_factor naval_critical_score_chance_factor_against naval_damage_factor naval_defense_factor naval_detection
    naval_enemy_fleet_size_ratio_penalty_factor naval_heavy_gun_hit_chance_factor naval_hit_chance naval_hit_chance_against naval_invasion_prep_speed naval_light_gun_hit_chance_factor naval_morale_factor
    naval_night_attack naval_retreat_chance naval_retreat_speed naval_speed_factor naval_strike naval_strike_agility_factor naval_strike_attack_factor naval_strike_targetting_factor
    naval_torpedo_cooldown_factor naval_torpedo_damage_reduction_factor naval_torpedo_hit_chance_factor navy_anti_air_attack navy_anti_air_attack_factor navy_capital_ship_attack_factor
    navy_capital_ship_defence_factor navy_carrier_air_agility_factor navy_carrier_air_attack_factor navy_carrier_air_targetting_factor navy_fuel_consumption_factor navy_leader_start_level navy_org_factor
    navy_screen_attack_factor navy_screen_defence_factor navy_submarine_attack_factor navy_submarine_defence_factor navy_submarine_detection_factor navy_visibility navy_weather_penalty night_spotting_chance
    no_compliance_gain no_supply_grace non_core_manpower nuclear_production_factor offence offensive_war_stability_factor operation_cost operation_outcome operative_death_on_capture_chance operative_slot
    org_loss_when_moving out_of_supply_factor own_operative_capture_chance_factor own_operative_detection_chance own_operative_detection_chance_factor party_popularity_stability_factor planning_speed
    political_power_cost political_power_factor political_power_gain positioning power_balance_daily power_balance_weekly production_factory_efficiency_gain_factor production_factory_max_efficiency_factor
    production_factory_start_efficiency_factor production_lack_of_resource_penalty_factor production_oil_factor production_speed_buildings_factor recon_factor recruitable_population
    recruitable_population_factor required_garrison_factor research_speed_factor resistance_activity resistance_damage_to_garrison resistance_damage_to_garrison_on_our_occupied_states resistance_decay
    resistance_decay_on_our_occupied_states resistance_garrison_penetration_chance resistance_growth resistance_growth_on_our_occupied_states resistance_target resistance_target_on_our_occupied_states
    resource_trade_cost_bonus_per_factory root_out_resistance_effectiveness_factor scientist_breakthrough_bonus_factor scientist_research_bonus_factor scientist_xp_gain_factor screening_efficiency
    send_volunteer_divisions_required send_volunteer_factor send_volunteer_size send_volunteers_tension shore_bombardment_bonus skill_bonus_factor sortie_efficiency special_forces_cap special_forces_cap_flat
    special_forces_min special_forces_training_time_factor special_project_speed_factor spotting_chance spotting_chance_against stability_factor stability_weekly stability_weekly_factor starting_compliance
    state_production_speed_buildings_factor state_resources_factor static_anti_air_damage_factor static_anti_air_hit_chance_factor strategic_bomb_visibility subjects_autonomy_gain
    supply_combat_penalties_on_core_factor supply_consumption_factor supply_factor surrender_limit terrain_penalty_reduction trade_opinion_factor training_time_army_factor training_time_factor
    truck_attrition_factor unit_upkeep_attrition_factor war_stability_factor war_support_factor war_support_weekly war_support_weekly_factor weekly_manpower winter_attrition winter_attrition_factor`.split(/\s+/));
  const ACTING_KINDS = /^(?:country_resource_\w+|(?:sp|specialization)_\w+_speed_factor|\w+_acceptance|(?:marines|mountaineers|paratroopers|rangers)_special_forces_contribution_factor|(?:boost_ideology|propaganda|control_trade|diplomatic_pressure)_mission_factor|(?:civilian|army|navy|airforce)_intel_(?:factor|to_others|decryption_bonus)|\w+_cost_factor|\w+_drift|(?:state_)?(?:repair|production)_speed_\w+_factor|(?:state_|local_)resources_\w+_factor|state_resource_(?:cost_)?\w+|\w+_doctrine_cost_factor|experience_gain_\w+?(?:_factor)?|special_project_\w*speed_factor|modifier_army_sub_unit_\w+_(?:attack|defence|max_org)_factor|army_(?:infantry|armor|artillery)_(?:attack|defence)_factor|military_industrial_organization_(?:research_bonus|task_capacity|size_up_requirement|funds_gain|design_team_assign_cost|design_team_change_cost|industrial_manufacturer_assign_cost|policy_cost|policy_cooldown)|(?:cavalry|motorized|mechanized|rocket|special_forces)_(?:attack|defence)_factor)$/;
  // Wars are fought by states and not by provinces, so what acts in them is close to the game and not the same.
  const ROUGHLY = /^(?:acclimatization_|ai_desired_|\w+_acceptance$|drift_defence|extra_trade_to_|overlord_trade_|opinion_gain_|faction_(?:influence|subject)_|army_|navy_|naval_|air_|land_night|attack_bonus|defense_bonus|breakthrough|offence|defence|cas_|combat_|dig_in|max_dig|max_plan|planning|attrition|enemy_a|heat_|winter_|out_of_supply|supply_|terrain_|special_forces|modifier_army|cavalry|motorized|mechanized|rocket|convoy_|fuel_|max_fuel|base_fuel|surrender_|max_surrender|resistance|compliance|industry_air)/;
  const HEARD = new Set(`on_annex on_army_leader_lost_combat on_army_leader_won_combat on_assume_faction_leadership on_before_peace_conference_start on_border_war_lost on_capitulation on_capitulation_immediate on_civil_war_end
    on_civil_war_end_before_annexation on_create_faction on_daily on_declare_war on_exile_government_reinstated on_faction_formed on_force_government on_fully_decrypted_cipher on_generate_wargoal
    on_government_change on_government_exiled on_guarantee on_join_faction on_justifying_wargoal_pulse on_leave_faction on_monthly on_naval_invasion on_new_term_election on_nuke_drop on_offer_join_faction
    on_operation_completed on_operative_captured on_operative_created on_operative_death on_operative_detected_during_operation on_operative_on_mission_spotted on_operative_recruited on_peace
    on_peaceconference_ended on_peaceconference_started on_puppet on_recall_volunteers on_release_as_free on_release_as_puppet on_ruling_party_change on_ruling_party_change_immediate on_send_volunteers
    on_startup on_state_control_changed on_subject_annexed on_subject_autonomy_level_change on_subject_free on_uncapitulation on_unit_leader_created on_unit_leader_level_up on_war on_war_relation_added
    on_wargoal_expire on_weekly`.split(/\s+/));

  const OTHER_EFFECTS = new Set(`activate_mission_tooltip add_ace add_civil_war_target add_decryption add_design_template_bonus add_divisional_commander_xp add_equipment_subsidy add_extra_shared_building_slots add_hanger_bays
    add_history_entry add_ideology_popularity add_mastery add_nationalism add_nationality add_party_popularity add_raid_history_entry add_random_valid_trait add_random_valid_trait_from_unit
    add_region_efficiency add_relation_rule_override add_scaled_political_power add_special_project_prototype_reward_progress add_state_resistance_compliance_modifier add_temporary_buff_to_units
    add_unit_medal_to_latest_entry ai_message boost_planning build_railway cancel_purchase_contract capture_by capture_operative career_profile_step_missiolini change_division_template change_tag_from
    character_list_tooltip clear_division_template_cap controlled_sideeffect country_leader_event country_lock_all_division_template create_colonial_division_template create_equipment_design
    create_operative_leader create_purchase_contract create_railway_gun delete_division_template delete_unit_template destroy_unit division_template_lock every_country_division 
    every_purchase_contract every_state_division execute_operation_coordinated_strike force_operative_leader_into_hiding force_update_map_mode free_operative free_random_operative harm_operative_leader
    kill_operative load_focus_tree_keep_progress mark_technology_tree_layout_dirty modify_timed_idea_days operative_leader_event pop_scope promote_officer_to_general raid_add_unit_experience raid_damage_units
    raid_reduce_project_progress_ratio random_country_division random_events random_purchase_contract random_state_division randomize_weather recall_attache recall_volunteers_from
    release_captured_generals_from release_from_captivity remove_civil_war_target remove_exile_tag remove_mines remove_operation_token remove_relation_rule_override remove_state_modifier
    remove_state_resistance_compliance_modifier reseed_division_commander reserve_dynamic_country reverse_add_opinion reverse_diplomatic_relation save_event_target select_tech_tree_icon_origin set_border_war
    set_border_war_data set_division_force_allow_recruiting set_division_template_cap set_division_template_lock set_equipment_version_number set_faction_member_upgrade_max set_faction_military_unlocked
    set_faction_research_unlocked set_faction_spymaster set_grid set_only_owner_can_build set_power_balance_gfx set_railway_level set_relation_rule set_support_attack set_unit_organization
    steal_random_tech_bonus store_ref strategic_province_location strategic_state_location teleport_railway_guns_to_deploy_province trigger_dynamic_country_event turn_operative turn_operative_leader
    uncomplete_mission unload_entity unlock_mio_trait_tooltip upgrade_economy_law`.split(/\s+/));
  const OTHER_TRIGGERS = new Set(`additional_supplies ai_has_role_division ai_has_role_template ai_irrationality ai_liberate_desire ai_wants_divisions air_group_air_battle_count all_operative_leader all_purchase_contracts amount
    amount_available any_country_division any_operative_leader any_purchase_contract any_state_division area armor arrested_operatives_percentage attack_skill_level average_stats base bombing_targets_level
    building_level buyer can_assign_supportive_scientist_to_faction can_be_captured can_be_fired can_build_railway can_select_trait can_use_occupation_law career_profile_check_medal
    career_profile_check_playthrough_ratio career_profile_check_playthrough_value career_profile_check_points career_profile_check_ratio career_profile_check_ribbon career_profile_check_value
    career_profile_has_player_flag career_profile_set_temp_playthrough_variable career_profile_set_temp_variable casualties_inflicted_by collaboration command_ratio compare_intel_with
    contract_contains_equipment days_mission_timeout days_since_last_strategic_bombing deal_completion debug_math_expr decryption_progress defense_level_against_operations defense_skill_level dig_in
    division_has_battalion_in_template division_has_majority_template divisions_in_border_state doctrine_level else else_if energy_ratio equipment_cost estimated_intel_max_armor estimated_intel_max_piercing
    faction_has_goal faction_upgrade_level fastest_unit friendly_unit frontage_full garrison_manpower_need hardness has_ability has_agency has_air_ledger has_air_volunteers_amount_from
    has_annex_war_goal_against has_any_captured_general has_any_custom_difficulty_setting has_any_general_captured_by has_any_grand_doctrine has_army_leader has_army_ledger has_artillery_ratio has_attache
    has_attache_from has_background_ideology has_battle_plan has_better_ideology has_better_than_max_autonomy has_bombardment has_bombing_war_support has_built has_captured_operative
    has_carrier_airwings_in_own_combat has_carrier_airwings_on_mission has_carrier_size has_casualties_war_support has_cavalry_ratio has_collected_reward has_combat_modifier has_completed_custom_achievement
    has_completed_subdoctrine has_completed_track has_completed_trait_tree has_convoys_war_support has_core_occupation_modifier has_country_custom_difficulty_setting has_custom_difficulty_setting
    has_design_based_on has_designer has_embargo has_enemy_fraction has_enemy_in_range has_enemy_naval_control has_enough_influence_for_leadership has_enthusiasm has_equipment_variant
    has_faction_military_unlocked has_faction_research_unlocked has_finished_collecting_for_operation has_flanked_opponent has_grand_doctrine has_high_piercing has_industry_to_become_leader
    has_manpower_for_recruit_change_to has_manpower_to_become_leader has_mastery has_mastery_level has_max_level has_max_planning has_mined has_mines has_mio_name has_nationality has_naval_control
    has_naval_invasion_against_state has_navy_ledger has_nuclear_strike has_nudged has_occupation_law has_occupation_modifier has_officer_name has_operation_token has_over_extended_supply
    has_preparations_for_operation has_province_flag has_railway_connection has_railway_level has_reached_max_level has_relation_with has_reserves has_retained_garrison has_same_ideology has_scripted_gui_open
    has_shine_effect_on_focus has_ship_size has_ship_type has_specialization has_spotted has_state_dynamic_modifier has_subdoctrine has_subdoctrine_in_track has_submarines has_supply has_tactic
    has_tech_sharing_group has_template_ai_majority_unit has_template_majority_unit has_terrain has_terrain_modifier has_transport has_unique_ideology has_unit_type has_unlocked_all_faction_goals has_volunteers
    has_volunteers_amount_from has_war_goal_against has_war_together has_wounded hidden_ideas intel_level_over intel_network_strength is_active_decryption_bonuses_enabled is_amphibious_invading
    is_amphibious_invasion is_assigned is_attacker is_attacking is_attacking_in_terrain is_being_harmed is_border_conflict is_border_conflict_defender is_cryptology_department_active is_decrypting is_defender
    is_defender_state is_defending is_deployed is_exiled_leader is_exiled_leader_from is_faction_goal_fulfilled is_fighting is_fighting_air_units is_fighting_in_strategic_region is_fighting_in_terrain
    is_fighting_in_weather is_fully_decrypted is_fully_encircled is_general_captured is_giving_guarantee_to is_having_lend_lease_with is_hq is_in_state is_invasion_hq is_leader_visible is_leading_army
    is_leading_army_group is_leading_army_in_province is_leading_volunteer_group is_leading_volunteer_group_with_original_country is_lend_leasing is_lost is_major_operation is_operating_in is_operation_type
    is_operative is_operative_captured is_preparing_operation is_primary_active_party is_promoted_from_unit is_running_operation is_shine_effect_active is_spymaster is_staging_coup is_target is_target_of_coup
    is_unit is_unit_template_reinforced is_unit_template_reserves is_using_equipment_type is_winning keyword lend_leasing less_combat_width_than_opponent licensing_subject limit logistics_skill_level
    max_available_volunteers min_planning mine_threat network_national_coverage network_strength night num_battalions num_battalions_with_type num_border_conflicts num_claimable_states num_equipment
    num_equipment_in_armies num_equipment_in_armies_k num_fake_intel_divisions num_finished_operations num_free_operative_slots num_guests num_nukes_being_dropped num_nukes_left_to_drop
    num_of_captured_operatives num_of_career_profile_points num_of_operatives num_operative_slots num_planes_stationed_in_regions num_target_equipment_in_enemy_army num_units num_units_in_states num_volunteers
    only_owner_can_build operation_risk operative_leader_mission operative_leader_operation party_leader_popularity party_popularity pc_current_score pc_does_state_stack_demilitarized
    pc_does_state_stack_dismantled pc_is_forced_government pc_is_forced_government_by pc_is_forced_government_to pc_is_liberated pc_is_on_losing_side pc_is_on_same_side_as pc_is_on_winning_side pc_is_puppeted
    pc_is_puppeted_by pc_is_state_claimed pc_is_state_claimed_and_taken_by pc_is_state_claimed_by pc_is_state_outside_influence_for_winner pc_is_untouched_loser pc_total_score pc_turn phase planning
    planning_skill_level province_vp ratio_progress received_expeditionary_forces recon_advantage reserves seller ships_in_area ships_in_state_ports skill_advantage state_and_terrain_strategic_value
    state_strategic_value temperature terrain time train_ratio unit_organization unit_strength volunteers war_support_daily weather`.split(/\s+/));
  // How many letters two names are apart, as far as `most` is of interest.
  function lettersApart(a, b, most) {
    if (Math.abs(a.length - b.length) > most) return most + 1;
    let row = Array.from({ length: b.length + 1 }, (_, i) => i), before = row;
    for (let i = 1; i <= a.length; i++) {
      const next = [i];
      let least = i;
      for (let j = 1; j <= b.length; j++) {
        const same = a[i - 1] === b[j - 1];
        next[j] = Math.min(row[j] + 1, next[j - 1] + 1, row[j - 1] + (same ? 0 : 1));
        if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) next[j] = Math.min(next[j], before[j - 2] + 1);
        least = Math.min(least, next[j]);
      }
      if (least > most) return most + 1;
      before = row; row = next;
    }
    return row[b.length];
  }

  // The game's calendar has no leap years.
  const MONTH = [0, 31, 59, 90, 120, 151, 181, 212, 243, 273, 304, 334];
  const isDate = (v) => typeof v === 'string' && /^\d+\.\d+(\.\d+){0,2}$/.test(v) && !isNumber(v);
  const dayOf = (text) => { const [y, m = 1, d = 1] = String(text).split('.').map(Number); return y * 365 + MONTH[Math.min(12, Math.max(1, m)) - 1] + d - 1; };
  const dateOf = (day) => {
    const y = Math.floor(day / 365), rest = day - y * 365;
    let m = 11;
    while (MONTH[m] > rest) m--;
    return [y, m + 1, rest - MONTH[m] + 1];
  };

  const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);
  const TAG = /^[A-Z][A-Z0-9]{2}$/, OBSERVER = 'Z0Z';  // the server knows this tag as well
  const NOT_TAGS = new Set(['AND', 'NOT']);
  const isTag = (k) => TAG.test(k) && !NOT_TAGS.has(k);
  const COMPARE = {
    '>': (a, b) => a > b, '<': (a, b) => a < b, '>=': (a, b) => a >= b, '<=': (a, b) => a <= b,
    '=': (a, b) => a === b, '!=': (a, b) => a !== b,
    greater_than: (a, b) => a > b, less_than: (a, b) => a < b, greater_than_or_equals: (a, b) => a >= b,
    less_than_or_equals: (a, b) => a <= b, equals: (a, b) => a === b, not_equals: (a, b) => a !== b,
  };
  const SLOTS = {
    wasteland: 0, enclave: 0, tiny_island: 0, small_island: 1, pastoral: 1, rural: 2, town: 4, large_town: 5,
    city: 6, large_city: 8, metropolis: 10, megalopolis: 12,
  };
  const FACTORIES = { industrial_complex: 'civ', arms_factory: 'mil', dockyard: 'nav' };
  const yes = () => true, no = () => false, never = () => null, nothing = () => {}, NOTHING = Object.freeze({});

  const NONE = [];
  const hashOf = (text) => { let n = 7; for (let i = 0; i < text.length; i++) n = (n * 31 + text.charCodeAt(i)) % 9973; return n; };

  class Ctx {
    // s: THIS, r: ROOT, f: FROM, p: the context PREV leads to, more: FROM.FROM and further, t: temporary variables,
    // o: the outermost context, which keeps tg: the event targets that were saved on the way
    constructor(s, r, f, p, more) { this.s = s; this.r = r; this.f = f; this.p = p; this.more = more || (p ? p.more : NONE); this.t = p ? p.t : {}; this.o = p ? p.o : this; this.tg = null; }
  }
  const into = (c, s) => new Ctx(s, c.r, c.f, c);

  /* ------------------------------------------------------------------- game */

  // data: { play: answer of /api/play, focuses, events, countries: {TAG: name}, start: '1936.1.1' }
  // A translator like that of the page, for where the page's own cannot come along: a worker gets only its dictionary.
  const speaker = (words) => (key, ...args) => ((words && Object.prototype.hasOwnProperty.call(words, key) ? words[key] : key)
    .replace(/\{(\d+)(?:\|([^|}]*)\|([^}]*))?[^}]*\}/g, (m, i, one, many) => (i >= args.length ? m : one === undefined ? args[i] : Number(args[i]) === 1 ? one : many)));

  // options: { T: translator, ai: the computer plays, seed }
  function createGame(data, options = {}) {
    const { play } = data;
    const T = options.T || speaker();
    const SIZES = {  // where the mod has no words of its own
      wasteland: T('Issız arazi'), enclave: T('Küçük bölge'), tiny_island: T('Küçücük ada'), small_island: T('Küçük ada'), pastoral: T('Otlak'), rural: T('Kırsal'),
      town: T('Kasaba'), large_town: T('Büyük kasaba'), city: T('Kent'), large_city: T('Büyük kent'), metropolis: T('Metropol'), megalopolis: T('Dev metropol'),
    };
    const tag = play.tag, loc = play.loc || {};
    // Whether every country plays its own tree, decisions and laws, and whether nobody is played at all: then `tag`
    // is a country without land, and the player only watches.
    const full = Boolean(data.trees), watched = tag === OBSERVER;
    // The numbers of the rules: from common/defines where the game or the mod has them, else the usual ones.
    const RULE = (name, usual) => (Number.isFinite((play.defines || {})[name]) ? play.defines[name] : usual);
    // The mod's categories of states: { slots, more: the other numbers that a state gets from it }.
    const kindsOfState = new Map();
    for (const [id, body] of Object.entries(play.stateCats || {})) {
      const all = parse(body).filter(e => !isList(e.v) && isNumber(e.v)).map(e => [e.k, Number(e.v)]);
      kindsOfState.set(id, { slots: all.reduce((n, [k, v]) => (k === 'local_building_slots' ? n + v : n), 0), more: all.filter(([k]) => k !== 'local_building_slots') });
    }
    const slotsOfKind = (cat) => (kindsOfState.has(cat) ? kindsOfState.get(cat).slots : SLOTS[cat] ?? 0);
    const kindKnown = (cat) => kindsOfState.has(cat) || cat in SLOTS;
    const baseStates = new Map();
    const statesKnown = (play.states || []).some(s => s.owner === tag || watched);
    if (statesKnown) for (const s of play.states) baseStates.set(s.id, { ...s, slots: slotsOfKind(s.cat), fl: {} });
    else baseStates.set(0, { id: 0, name: '', owner: tag, cores: [tag], mp: 0, b: {}, slots: 25, fl: {}, made: true });

    const typeGroup = {};  // sub-ideology -> ideology
    for (const [group, body] of Object.entries(play.ideologies || {})) {
      typeGroup[group] = group;
      for (const e of get(parse(body), 'types', []) || []) if (e.k || e.v) typeGroup[e.k || e.v] = group;
    }
    const FOCUS_DAYS = RULE('FOCUS_POINT_DAYS', 7), FOCUS_POWER = RULE('FOCUS_PROGRESS_PP', 1), DAILY_POWER = RULE('BASE_POLITICAL_POWER_INCREASE', 2);
    const FOUR = ['democratic', 'communism', 'fascism', 'neutrality'];
    const ideologies = Object.keys(play.ideologies || {}).length ? Object.keys(play.ideologies) : FOUR;
    const groupOf = (name) => typeGroup[name] || name;

    let W = null;             // the whole state of the game: plain data, so it can be saved and rewound
    let owned = null;         // tag -> state ids
    let works = 0;            // grows whenever a building is added or lost
    let moves = 0;            // grows whenever a state changes hands, so that the map knows when to look
    let modifiers = new Map();
    let factories = new Map();
    let stops = [];           // what happened since the page last looked
    let depth = 0, steps = 0;
    const unknown = new Map(); // conditions that need an answer from the player
    const missing = new Map(); // commands without a simulation: key -> { key, sample, count }
    const problems = new Map(); // mistakes in the mod that showed up while playing
    const log = [];

    const miss = (e) => {
      const seen = missing.get(e.k);
      if (seen) seen.count++;
      else missing.set(e.k, { key: e.k, sample: source(e).slice(0, 300), count: 1 });
    };
    // Names that no table knows, collected while compiling: also in branches that never run.
    const strange = new Map(); // 'effect add_x' -> { kind, key, sample, from: ['focus:ID', ...] }
    const met = new Set();     // what was run into since a scenario asked last: the same names, and code that cannot be read
    let origin = '';
    const TYPED = '\u0000';   // the origin of what somebody types in to look at: it says nothing about the mod
    let looking = false, strays = [];  // see aside
    const compiled = (what, run) => { const before = origin; origin = what; try { return run(); } finally { origin = before; } };
    const doubt = (kind, e) => {
      if (origin === TYPED) return;
      const id = `${kind} ${e.k}`;
      let s = strange.get(id);
      if (!s) strange.set(id, s = { kind, key: e.k, sample: source(e).slice(0, 300), from: [] });
      if (origin && s.from.length < 20 && !s.from.includes(origin)) s.from.push(origin);
    };
    const flaws = [];          // found while the scripts are compiled, which happens once: they stay for every game
    const flaw = (map, key, value) => { if (origin === TYPED) return; flaws.push([map, key, value]); map.set(key, value); };
    const damaged = (e) => { const text = T('Bu kod okunamadı: {0}', source(e).slice(0, 200)); flaw(problems, text, 0); return () => { if (!looking) met.add(text); return true; }; };
    // What is only looked at is no mistake of the mod, unless its code is read for the first time on that occasion.
    const problem = (text) => { if (!problems.has(text) && origin !== TYPED && (!looking || origin)) problems.set(text, W ? W.day : 0); };
    const note = (kind, text, extra) => {
      if (W.quiet) return;
      log.push({ day: W.day, kind, text, ...extra });
      W.logged = log.length;
    };

    /* ----- countries and states */

    // men: characters in the country, roles: advisor roles given by scripts, que: buildings under construction, lab: research slots,
    // bon: research bonuses, res: resources from scripts, bop: balances of power, lines: production, stock: equipment, imp: civilian
    // factories that pay for imports, own: designs of the country, tpl: division templates, div: divisions by template, trn: divisions in training
    // arm: where the divisions stand, mov: those on their way, on: the army is called up, pot: production of a country without lines,
    // beg: the day each of its wars began, agg: wars it began, out: it has given up, sc: points for the peace, dead: losses, at0: the day of the last war, post: orders for the fronts
    // wing: fighters, close support and bombers, navy: big ships, escorts and submarines, both without those in stock; fly, sea: shares of
    // them by region and by sea, raid: the bombers go for factories, goal: the sea of the next landing, hurt: arms production lost to bombs,
    // sunk: share of the convoys that does not arrive, boats: convoys, fu: fuel [in store, made, used, room], toll: lost and shot planes,
    // lost and sunk ships, lost convoys, wish: what the player wants flown and sailed, drill: exercises, taught: has the doctrines of the years before,
    // gen: commanders, less: cheaper doctrines, hit: atom bombs that fell on it
    const newFields = () => ({ men: {}, roles: {}, que: [], lab: [], bon: [], res: {}, bop: {}, lines: [], stock: {}, imp: {}, own: {}, tpl: {}, div: {}, trn: [], arm: {}, mov: [], on: 0, pot: 0, agg: {}, beg: {}, out: 0, sc: 0, dead: 0, at0: 0, sail: 0, sin: 0, post: {},
      wing: null, navy: null, fly: {}, sea: {}, raid: 0, goal: -1, hurt: 0, sunk: 0, boats: -1, fu: null, toll: [0, 0, 0, 0, 0], wish: {}, drill: [0, 0, 0], taught: 0, gen: {}, less: [], hit: 0 });
    // The focus under way and what goes on beside it: [until when] decisions and missions, waiting and taken ones, hidden,
    // skipped and unlocked focuses, the last focus. The played country has them in W, every other one in its own record.
    const newMind = () => ({ focus: null, dec: {}, mis: {}, wait: {}, taken: {}, hid: {}, byp: {}, open: {}, last: '' });
    const NO_MIND = Object.freeze(newMind());
    const mindOf = (t) => (t === tag ? W : (W.c[t] || NO_MIND).mind || NO_MIND);
    const ownMind = (t) => (t === tag ? W : country(t).mind || (country(t).mind = newMind()));
    const isGreat = (t) => W.great.includes(t);  // one of the great powers, see below
    // A country as its own file starts it, or a blank one.
    function blank(t) {
      const n = nations.get(t) || {};
      return {
        pp: 0, st: n.st ?? 0.5, ws: n.ws ?? 0.5, mp: 0, xp: [0, 0, 0], cp: 0, slots: 2, gov: groupOf(n.gov || ''), pop: { ...n.pop }, leads: {},
        ideas: Object.fromEntries((n.ideas || []).map(id => [id, 0])), fl: {}, v: {}, tech: {}, done: {}, op: {}, wars: [], offs: {}, dyn: {}, fac: '', lord: '', aut: '', cos: '', cap: n.cap || 0, mind: null, ...newFields(), ...staffOf(t, n.men),
      };
    }
    // Who serves another country from the start: its characters and its leaders.
    const staffs = new Map();
    function staffOf(t, men) {
      if (!men) return null;
      if (!staffs.has(t)) {
        const leads = {};
        for (const id of men) for (const role of play.characters[id] === undefined ? NONE : all(parse(play.characters[id]), 'country_leader')) { const l = leaderFrom(id, role.v); leads[groupOf(l.ideology)] = l; }
        staffs.set(t, leads);
      }
      const leads = {}, known = staffs.get(t);
      for (const g in known) leads[g] = { ...known[g], traits: [...known[g].traits] };
      return { men: Object.fromEntries(men.map(id => [id, 1])), leads };
    }
    const country = (t) => W.c[t] || born(t);
    function born(t) { W.c[t] = blank(t); if (looking) strays.push(t); if (pledges) { loose.add(t); factories.delete(t); } return W.c[t]; }
    const peek = (t) => W.c[t];
    const stateOf = (id) => W.s[id] || baseStates.get(id);
    let rewritten = null;  // while the trace looks at a command: the states that it writes -> how they were
    function writeState(id) {
      let s = W.s[id];
      if (rewritten !== null && !rewritten.has(id)) rewritten.set(id, s ? JSON.stringify(s) : '');
      if (!s) {
        const b = baseStates.get(id);
        if (!b) return null;
        s = W.s[id] = { ...b, b: { ...b.b }, cores: [...b.cores], fl: { ...b.fl } };
      }
      sums.delete(id); spare[0].delete(id);
      // Only who owns it and who holds it count it. When it changes hands, `moves` empties the rest.
      respent(s.owner);
      if (s.con) respent(s.con);
      return s;
    }
    let countedAt = -1;
    const uncount = () => { factories.clear(); bare.clear(); funders = null; riches.clear(); spare[1].clear(); spare[2].clear(); };
    const recount = () => { countedAt = moves; uncount(); };
    function ownedBy(t) {
      if (!owned) {
        owned = new Map();
        for (const id of baseStates.keys()) {
          const o = stateOf(id).owner;
          if (owned.has(o)) owned.get(o).push(id); else owned.set(o, [id]);
        }
      }
      return owned.get(t) || [];
    }
    const held = new Map();  // who holds the seats of the played country, by seat
    let riches = new Map();  // resources of a country, until a state or a modifier changes
    let sums = new Map();    // what the modifiers of a state add up to, until something in it changes
    // Whether such a modifier is in force may depend on factories and slots, which it changes itself. So its condition
    // is asked in a world without the modifiers that have one, and what is counted there is kept apart.
    let spare = [new Map(), new Map(), new Map()], asking = false;
    const swap = () => { const now = [sums, factories, riches]; [sums, factories, riches] = spare; spare = now; asking = !asking; };
    const inPlain = (read) => { if (asking) return read(); swap(); try { return read(); } finally { swap(); } };
    let stirring = null;     // a modifier of a state depends on something that changes by itself; null: to be looked up
    const restless = (id) => play.dynamic[id] !== undefined && (alive(id) || dynamicNumbers(id).some(([, n]) => typeof n === 'function'));
    const unsum = () => { sums.clear(); spare[0].clear(); };
    const stir = () => {
      if (stirring === null) { stirring = false; for (const id of baseStates.keys()) for (const x in stateOf(id).dyn || NOTHING) if (restless(x)) stirring = true; }
      if (stirring) { unsum(); uncount(); }
    };
    const touch = (t) => { modifiers.delete(t); riches.delete(t); if (pledges) loose.add(t); };
    // The factories of a country are no longer the same, nor are those of whoever gets a part of them.
    function respent(t) { riches.delete(t); if (funders && funders.has(t)) { factories.clear(); bare.clear(); } else { factories.delete(t); bare.delete(t); } }
    const OCCUPIED = 0.25;  // what an occupied state gives, before its people have settled down or risen up
    // Land that was taken and whose people belong to somebody else has cmp, how far they go along, and rst, how far they resist.
    const taken = (s) => s.cmp !== undefined || s.rst !== undefined;
    const underForce = (s) => OCCUPIED * (1 + 0.8 * (s.cmp || 0) / 100) * (1 - (s.rst || 0) / 125);
    const underRule = (s, t) => (taken(s) && !s.cores.includes(t) ? clamp(0.7 + 0.3 * (s.cmp || 0) / 100 - (s.rst || 0) / 250, 0.1, 1) : 1);
    // What the known technologies give together; only a new technology changes it.
    const techSums = new Map();
    let techFrontier = null;  // technologies whose predecessors are known, in the order of the files
    const touchTech = (t) => { mights.delete(t); techSums.delete(t); if (t === tag) techFrontier = onOffer = null; touch(t); };
    function countTech(all, id) {  // the factors of consumer goods multiply, so they stay apart
      for (const e of techNumbers(id)) if (e[0] === 'consumer_goods_factor') all.goods.push(e); else all.sum.set(e[0], (all.sum.get(e[0]) || 0) + e[1]);
    }
    function techSum(t) {
      let all = techSums.get(t);
      if (!all) {
        techSums.set(t, all = { goods: [], sum: new Map() });
        for (const id in country(t).tech) countTech(all, id);
      }
      return all;
    }
    const WORKS = { ...FACTORIES };  // buildings that count as factories; a mod may have more of them, see `yards`
    // A scope is a country, a state or a thing of a country: 'mio:GER:token', see below.
    const landlord = (c) => (typeof c.s === 'string' ? (c.s.length > 3 ? c.s.slice(4, 7) : c.s) : (stateOf(c.s) || {}).owner);
    const here = (c) => country(landlord(c));
    // Only the country being played is simulated; numbers of the others are not known.
    const mine = (c, read) => (landlord(c) === tag ? read(country(tag)) : null);
    // The same for what a country with a mind of its own has as well.
    const minded = (c, read) => { const t = landlord(c); return t && (t === tag || full) ? read(country(t), t) : null; };
    const actor = (c) => (full && landlord(c)) || tag;  // whose decisions a script means
    // In a living world the others are simulated as well, as far as their files say how they begin.
    const sure = (t) => t === tag || Boolean((W.live || W.calm) && nations.has(t));
    const known = (c, read) => { const t = landlord(c); return sure(t) ? read(country(t), t) : null; };

    function exists(t) {
      if (t === tag) return !watched;
      const c = peek(t);
      if (c && c.gone) return false;
      if (c && c.born) return true;
      return statesKnown ? ownedBy(t).length > 0 : null;
    }

    function factoriesOf(t) {
      if (countedAt !== moves) recount();
      if (pledges && !asking && (!funders || loose.size)) seeFunders();
      let f = factories.get(t);
      if (f) return f;
      f = { civ: 0, mil: 0, nav: 0 };
      let away = 0;
      const part = { civ: 0, mil: 0, nav: 0 };
      for (const id of ownedBy(t)) {
        const s = stateOf(id), { b } = s;
        if (s.con) { away++; continue; }  // somebody else holds it
        const share = underRule(s, t) * (local(s, 'local_factories') + 1), to = share === 1 ? f : part;
        for (const k in WORKS) to[WORKS[k]] += (s.dm ? sound(s, k) : b[k] || 0) * share;
      }
      for (const k in part) f[k] += Math.floor(part[k]);
      // An occupied state works for the occupier, but badly.
      const all = heldBy(t);
      if (all.length > ownedBy(t).length - away) {
        const some = { civ: 0, mil: 0, nav: 0 };
        for (const id of all) { const s = stateOf(id), { b, owner, cores } = s; if (owner !== t) { const share = (cores.includes(t) ? 0.9 : underForce(s)) * (local(s, 'local_factories') + 1); for (const k in WORKS) some[WORKS[k]] += (s.dm ? sound(s, k) : b[k] || 0) * share; } }
        for (const k in some) f[k] += Math.floor(some[k]);
      }
      const c = peek(t);
      // What a script or a hand from outside took away may be more than what is left after a defeat.
      if (c) for (const k in WORKS) if (c.offs[k]) f[WORKS[k]] = Math.max(0, f[WORKS[k]] + c.offs[k]);
      if (pledges && c && !asking) pledged(t, f);
      f.all = f.civ + f.mil + f.nav;
      factories.set(t, f);
      return f;
    }

    // Factories that work for somebody else: those of a subject for its overlord, and what a spirit gives to another country.
    const pledges = [play.autonomy, play.ideas, play.traits].some(x => /(?:cic|mic)_to_(?:overlord|target)_factor/.test(JSON.stringify(x || {})));
    const bare = new Map();  // what everybody has before anything is sent
    const sends = (t, to, civ, own) => { const m = modifiersOf(t), k = civ ? 'cic' : 'mic'; return Math.floor(own[civ ? 'civ' : 'mil'] * clamp((country(t).lord === to ? m[`${k}_to_overlord_factor`] || 0 : 0) + (m[`${k}_to_target_factor@${to}`] || 0), 0, 1) + 1e-9); };
    let funders = null;           // who gives factories away, and to whom how many, as text; null: to be looked up
    const loose = new Set();     // whose modifiers have changed since then
    function gives(t) {
      const c = W.c[t], m = c && !c.gone ? modifiersOf(t) : NOTHING;
      let said = c && c.lord && (m.cic_to_overlord_factor || m.mic_to_overlord_factor) ? `${c.lord} ${m.cic_to_overlord_factor} ${m.mic_to_overlord_factor}` : '';
      for (const k in m) if (m[k] && (k.startsWith('cic_to_target_factor@') || k.startsWith('mic_to_target_factor@'))) said += ` ${k} ${m[k]}`;
      return said;
    }
    // Only when such a gift has changed is everything counted again.
    function seeFunders() {
      const list = funders ? [...loose] : Object.keys(W.c);
      let same = funders !== null;
      if (!funders) funders = new Map();
      loose.clear();
      for (const t of list) { const now = gives(t); if (now !== (funders.get(t) || '')) { same = false; if (now) funders.set(t, now); else funders.delete(t); } }
      if (!same) { factories.clear(); bare.clear(); }
    }
    const bareOf = (t) => { if (!bare.has(t)) { factories.delete(t); factoriesOf(t); } return bare.get(t); };
    function pledged(t, f) {
      const own = { civ: f.civ, mil: f.mil };
      bare.set(t, own);
      if (funders.has(t)) for (const x in W.c) if (x !== t && !W.c[x].gone) { f.civ -= sends(t, x, true, own); f.mil -= sends(t, x, false, own); }
      for (const x of funders.keys()) {
        if (x === t || !funders.get(x).includes(t)) continue;
        const theirs = bareOf(x);
        f.civ += sends(x, t, true, theirs); f.mil += sends(x, t, false, theirs);
      }
      f.civ = Math.max(0, f.civ); f.mil = Math.max(0, f.mil);
    }

    const numbers = (body) => (isList(body) ? body : []).filter(e => !isList(e.v) && Number.isFinite(Number(e.v))).map(e => [e.k, Number(e.v)]);
    // Those against or towards one country are kept with its name: attack_bonus_against@GER.
    const inBlocks = (ast) => [...all(ast, 'modifier').flatMap(e => numbers(e.v)), ...all(ast, 'research_bonus').flatMap(e => numbers(e.v).map(([k, n]) => [`research@${k}`, n])),
      ...all(ast, 'targeted_modifier').flatMap(e => numbers(e.v).map(([k, n]) => [`${k}@${get(e.v, 'tag', '')}`, n]))];
    const once = (read) => { const known = new Map(); return (id) => { let v = known.get(id); if (!v) known.set(id, v = read(id)); return v; }; };
    // What an ideology and a degree of dependence bring along, numbers and rules.
    const creed = once(g => { const ast = parse((play.ideologies || {})[g]); return { nums: all(ast, 'modifiers').flatMap(e => numbers(e.v)), rules: rulesIn(ast, 'rules') }; });
    const bonds = once(id => { const key = (play.autonomy || NOTHING)[id] !== undefined ? id : `autonomy_${id}`, ast = parse((play.autonomy || NOTHING)[key]); return { nums: all(ast, 'modifier').flatMap(e => numbers(e.v)), rules: rulesIn(ast, 'rule') }; });
    const rulesIn = (ast, key) => { const out = {}; for (const b of all(ast, key)) for (const e of isList(b.v) ? b.v : NONE) if (e.v === 'yes' || e.v === 'no') out[e.k] = e.v === 'yes'; return out; };
    // What a country is allowed to do: by script, by its spirits and laws, by its overlord, by its ideology. null: nothing says so.
    function mayDo(t, rule) {
      const c = country(t);
      if (c.rul && rule in c.rul) return c.rul[rule];
      for (const id in c.ideas) { const i = ideaOf(id); if (i && i.rules && rule in i.rules) return i.rules[rule]; }
      if (c.lord && rule in bonds(c.aut).rules) return bonds(c.aut).rules[rule];
      const own = creed(c.gov).rules;
      return rule in own ? own[rule] : null;
    }
    const traitNumbers = once(id => numbers(parse(play.traits[id])));
    const techNumbers = once(id => { const t = techs.get(id) || docs.get(id); return t ? numbers(parse(t.mods)) : []; });
    // Some dynamic modifiers take their numbers from variables: then a change of a variable changes the modifiers.
    const moving = Object.values(play.dynamic || {}).some(body => parse(body).some(e => !isList(e.v) && !isNumber(e.v) && !['yes', 'no'].includes(e.v) && !['icon', 'name', 'desc'].includes(e.k)));
    // Those that read the game itself (num_of_civilian_factories) are added up anew every day.
    const alive = once(id => parse(play.dynamic[id]).some(e => { if (e.k === 'enable' && isList(e.v)) return true; if (isList(e.v) || isNumber(e.v)) return false; const { key } = place(e.v); return key in READ || key.includes('@'); }));
    const terms = once(id => { const ast = parse(play.dynamic[id]), of = (k) => (find(ast, k) ? conditions(get(ast, k, [])) : null); return { on: of('enable'), off: of('remove_trigger') }; });
    const applies = (id, c) => { const { on } = terms(id); return !on || on(c) !== false; };
    const dynamicNumbers = once(id => parse(play.dynamic[id]).filter(e => !isList(e.v) && e.v !== 'yes' && e.v !== 'no' && !['icon', 'name', 'desc'].includes(e.k)).map(e => [e.k, number(e.v)]));

    // Everything that gives a country modifiers: calls add(list, kind, id) for each. `apart`: every technology by itself.
    function eachSource(t, add, apart = false) {
      const c = country(t);
      for (const id in c.ideas) { const idea = ideaOf(id); if (idea && (!idea.when || idea.when(self(t)) !== false)) add(idea.numbers, 'idea', id); }
      add(creed(c.gov).nums, 'creed', c.gov);
      if (c.lord) add(bonds(c.aut).nums, 'word', c.aut);
      if (apart) for (const id in c.tech) add(techNumbers(id), 'word', id);
      else { const known = techSum(t); add(known.goods); add(known.sum); }
      for (const id in c.bop) {
        const b = c.bop[id], range = rangeOf(id, b.v);
        if (range) add(range.numbers, 'word', id);
        for (const m in b.m) add(staticNumbers(m), 'word', m);
      }
      for (const id of (leaderOf(t) || {}).traits || []) add(traitNumbers(id), 'word', id);
      for (const id in c.dyn) if (applies(id, self(t))) add(dynamicNumbers(id).map(([k, n]) => [k, typeof n === 'function' ? Number(n(self(t))) || 0 : n]), 'word', id);
      for (const [b, y] of grants) for (const id of heldBy(t)) { const s = stateOf(id); if (s.b[b] && (!y.for.length || y.for.includes(t))) add(y.land.map(([k, n]) => [k, n * sound(s, b)]), 'yard', b); }
      const m = mindOf(t);
      for (const id in m.dec) { const d = decisionOf(id); if (d) add(d.numbers, 'word', id); }
      if (m.steady && steadies.has(m.steady)) add(steadies.get(m.steady).mods, 'word', m.steady);
      if (c.spy) { for (const id in c.spy.up) for (const l of ((upgradesKnown.get(id) || NOTHING).levels || NONE).slice(0, c.spy.up[id])) add(l.mods, 'word', id); add(spyWorks(t), 'word', c.spy.job ? c.spy.job.id : ''); }
      if (c.fac && W.fac[c.fac] && W.fac[c.fac].r) for (const r of Object.values(W.fac[c.fac].r)) if (pactRules.has(r)) add(pactRules.get(r).mods, 'word', r);
    }
    const moods = new Map();  // which conditional spirits each sum counts, see freshen
    function modifiersOf(t) {
      let sum = modifiers.get(t);
      if (sum) return sum;
      sum = {};
      let goods = 1;
      modifiers.set(t, sum);  // now already: a value may be a variable that asks for a modifier
      eachSource(t, (list) => { for (const [k, n] of list) { sum[k] = (sum[k] || 0) + n; if (k === 'consumer_goods_factor') goods *= 1 + n; } });
      sum.goods = goods;  // the factors of consumer goods multiply
      if (moody) moods.set(t, spiritsHold(t));
      return sum;
    }
    const mod = (t, key) => modifiersOf(t)[key] || 0;
    // The same with names: modifier -> [{ name, n }], for one modifier or for all.
    function namedSources(t, only = '') {
      const out = new Map();
      eachSource(t, (list, kind, id) => {
        let name;
        for (const [k, n] of list) {
          if (!n || (only && k !== only)) continue;
          if (name === undefined) name = kind === 'idea' ? ideaName(id) : kind === 'creed' ? ideologyName(id) : kind === 'yard' ? buildingName(id) : plain(localOf(t, id));
          let parts = out.get(k);
          if (!parts) out.set(k, parts = []);
          const same = parts.find(x => x.name === name);
          if (same) same.n += n; else parts.push({ name, n });
        }
      }, true);
      return out;
    }
    const partsOf = (t, key) => namedSources(t, key).get(key) || [];
    // Every modifier of a country as a line, with its sources and how far it is simulated.
    function ledger(t = tag) {
      const out = [];
      for (const [key, parts] of namedSources(t)) {
        const all = parts.reduce((n, x) => n + x.n, 0), said = describeModifiers([{ k: key, v: String(Math.round(all * 1e6) / 1e6) }])[0];
        if (said) out.push({ key, ...said, grade: grade('modifier', key), parts: parts.map(x => ({ name: x.name, ...describeModifiers([{ k: key, v: String(Math.round(x.n * 1e6) / 1e6) }])[0] })) });
      }
      return out.sort((a, b) => a.t.localeCompare(b.t));
    }
    const leaderOf = (t) => { const c = country(t); return c.leads[c.gov] || null; };

    // Being at war unsettles a country; whoever was attacked rallies, whoever attacked does not.
    const AT_WAR = RULE('BASE_STABILITY_WAR_FACTOR', -0.2), BY_PARTY = RULE('BASE_STABILITY_PARTY_POPULARITY_FACTOR', 0.15), ATTACKER = RULE('WAR_SUPPORT_OFFNSIVE_WAR', -0.2), ATTACKED = RULE('WAR_SUPPORT_DEFENSIVE_WAR', 0.2), BY_TENSION = RULE('WAR_SUPPORT_TENSION_IMPACT', 0.4);
    const wagesWar = (c, began) => { for (const x of c.wars) if (Boolean(c.agg[x]) === began) return true; return false; };
    function stabilityParts(t) {
      const c = country(t), m = modifiersOf(t), out = [[T('Temel'), c.st], ...partsOf(t, 'stability_factor').map(x => [x.name, x.n]), [T('İktidar partisinin desteği'), (c.pop[c.gov] || 0) / 100 * Math.max(0, BY_PARTY + (m.party_popularity_stability_factor || 0))]];
      if (c.wars.length) out.push([T('Savaş'), Math.min(0, AT_WAR + (m.war_stability_factor || 0) + (m.offensive_war_stability_factor && wagesWar(c, true) ? m.offensive_war_stability_factor : 0) + (m.defensive_war_stability_factor && wagesWar(c, false) ? m.defensive_war_stability_factor : 0))]);
      return out;
    }
    function supportParts(t) {
      const c = country(t), out = [[T('Temel'), c.ws], ...partsOf(t, 'war_support_factor').map(x => [x.name, x.n]), [T('Dünya gerginliği'), W.threat / 100 * BY_TENSION]];
      if (c.wars.length) { if (wagesWar(c, true)) out.push([T('Saldırı savaşı'), ATTACKER]); if (wagesWar(c, false)) out.push([T('Savunma savaşı'), ATTACKED]); }
      return out;
    }
    // The same sums without the names: asked for thousands of times a year.
    function stability(t) {
      const c = country(t), m = modifiersOf(t), n = c.st + (m.stability_factor || 0) + (c.pop[c.gov] || 0) / 100 * Math.max(0, BY_PARTY + (m.party_popularity_stability_factor || 0));
      if (!c.wars.length) return clamp(n, 0, 1);
      return clamp(n + Math.min(0, AT_WAR + (m.war_stability_factor || 0) + (m.offensive_war_stability_factor && wagesWar(c, true) ? m.offensive_war_stability_factor : 0) + (m.defensive_war_stability_factor && wagesWar(c, false) ? m.defensive_war_stability_factor : 0)), 0, 1);
    }
    function warSupport(t) {
      const c = country(t), n = c.ws + mod(t, 'war_support_factor') + W.threat / 100 * BY_TENSION;
      return clamp(c.wars.length ? n + (wagesWar(c, true) ? ATTACKER : 0) + (wagesWar(c, false) ? ATTACKED : 0) : n, 0, 1);
    }
    function politicalPower(t) {
      const s = stability(t), effect = s < 0.5 ? (s - 0.5) : (s - 0.5) * 0.4;
      const gain = DAILY_POWER + mod(t, 'political_power_gain'), factor = mod(t, 'political_power_factor');
      const focus = mindOf(t).focus ? FOCUS_POWER : palettes.length ? steadyCost(t) : 0;
      const orgs = t === tag && haveOrgs ? orgCosts(country(t)) : 0;  // what designers and makers cost a day
      const upkeep = mod(t, 'political_power_cost') + (country(t).rel ? talks(t) : 0);
      return { gain, factor, stability: effect, focus, orgs, upkeep, daily: gain * Math.max(0, 1 + factor + effect) - focus - orgs - upkeep };
    }
    /* The people of a country grow by a share of what they were, which is kept for the whole country and not in every
       state. A state that changes hands takes along what it has grown by, see giveState. */
    const GROWTH = RULE('POPULATION_YEARLY_GROWTH_BASE', 0.015) * 7 / 365;
    const grown = (t) => 1 + ((peek(t) || NOTHING).grow || 0);
    const headsIn = (s) => Math.round((s.mp || 0) * grown(s.owner));
    // How many of its people a state sends: from land that was taken few come.
    function willing(s, t) {
      const n = taken(s) && !s.cores.includes(t) ? 0.1 + (s.cmp || 0) / 200 : 1, m = stateMods(s);
      return m === NOTHING ? n : Math.max(0, n + (s.cores.includes(t) ? 0 : (m.local_non_core_manpower || 0) + (m.non_core_manpower || 0))) * Math.max(0, 1 + (m.local_manpower || 0) + (m.recruitable_population_factor || 0));
    }
    // The part of the men that a subject keeps ready for its overlord.
    const menFor = (t) => { let n = 0; for (const x in W.c) if (W.c[x].lord === t && !W.c[x].gone) { const share = mod(x, 'autonomy_manpower_share'); if (share > 0) n += share * raised(x); } return n; };
    const manpower = (t) => Math.max(0, Math.round(raised(t) * (country(t).lord ? 1 - clamp(mod(t, 'autonomy_manpower_share'), 0, 1) : 1) + menFor(t) + country(t).mp));
    function raised(t) {
      let people = 0;
      for (const id of ownedBy(t)) { const s = stateOf(id); if (!s.con) people += (s.mp || 0) * willing(s, t); }
      people *= grown(t);
      return people * Math.max(0, mod(t, 'conscription') + mod(t, 'recruitable_population')) * Math.max(0, 1 + mod(t, 'conscription_factor') + mod(t, 'recruitable_population_factor'));
    }

    /* ----- names and texts */

    const ideaName = (id) => { const i = ideaOf(id); return text(id) || (i && i.name) || id; };
    function countryName(t) {
      const c = W && peek(t), gov = c && c.gov;
      if (c && c.was) { const own = text(`${c.was}_${gov}`), whole = countryName(c.was); return own && own !== whole ? own : `${whole} (${ideologyName(gov)})`; }
      if (c && c.cos) { const n = loc[`${c.cos}_${gov}`] || loc[c.cos]; if (n) return text(`${c.cos}_${gov}`) || text(c.cos); }
      return (gov && loc[`${t}_${gov}`] && text(`${t}_${gov}`)) || (data.countries || {})[t] || text(t) || t;
    }
    const seatName = (id) => text(id) || SEAT_NAMES[id] || id.replace(/_/g, ' ');
    const SEAT_NAMES = {
      laws: T('Yasalar'), mobilization_laws: T('Askere alma yasası'), economy: T('Ekonomi yasası'), trade_laws: T('Ticaret yasası'), political_advisor: T('Siyasi danışman'), military_staff: T('Askeri kadro'), theorist: T('Kuramcı'), army_chief: T('Kara kuvvetleri komutanı'),
      navy_chief: T('Deniz kuvvetleri komutanı'), air_chief: T('Hava kuvvetleri komutanı'), high_command: T('Yüksek komuta'), research_production: T('Tasarımcılar ve sanayi'), tank_manufacturer: T('Tank tasarımcısı'), naval_manufacturer: T('Gemi tasarımcısı'),
      aircraft_manufacturer: T('Uçak tasarımcısı'), materiel_manufacturer: T('Teçhizat tasarımcısı'), industrial_concern: T('Sanayi kuruluşu'),
    };
    const RESOURCES = { oil: T('Petrol'), aluminium: T('Alüminyum'), rubber: T('Kauçuk'), tungsten: T('Tungsten'), steel: T('Çelik'), chromium: T('Krom'), coal: T('Kömür') };
    const resourceName = (id) => plain(text(`PRODUCTION_MATERIALS_${id.toUpperCase()}`) || text(`state_resource_${id}`)) || RESOURCES[id] || id;
    const FOUR_NAMES = { democratic: T('Demokratik'), communism: T('Komünist'), fascism: T('Faşist'), neutrality: T('Tarafsız') };
    const FOUR_COLOURS = { democratic: [62, 108, 184], communism: [166, 56, 48], fascism: [132, 96, 58], neutrality: [116, 124, 134] };
    const ideologyName = (g) => text(g) || FOUR_NAMES[g] || g;
    const stateName = (id) => { const s = stateOf(id); return !s ? T('Eyalet {0}', id) : s.made ? T('Bir eyalet') : s.label || text(s.name) || T('Eyalet {0}', id); };
    const scopeName = (s) => (typeof s === 'string' ? (s.length > 3 ? thingName(s) : countryName(s)) : stateName(s));
    const BUILDINGS = {
      industrial_complex: T('Sivil fabrika'), arms_factory: T('Askeri fabrika'), dockyard: T('Tersane'), infrastructure: T('Altyapı'),
      air_base: T('Hava üssü'), naval_base: T('Deniz üssü'), bunker: T('Kara tahkimatı'), coastal_bunker: T('Kıyı tahkimatı'),
      anti_air_building: T('Hava savunması'), radar_station: T('Radar'), synthetic_refinery: T('Sentetik rafineri'),
      fuel_silo: T('Yakıt deposu'), nuclear_reactor: T('Nükleer reaktör'), rail_way: T('Demiryolu'), supply_node: T('İkmal merkezi'), rocket_site: T('Roket sahası'),
    };
    const buildingName = (b) => text(b) || BUILDINGS[b] || b.replace(/_/g, ' ');
    const focusName = (id, t = tag) => { const f = groveOf(t).byId.get(id); return (f && f.title) || text(id) || id; };
    const eventName = (id) => { const e = events.get(id); return (e && e.title && plain(e.title)) || id; };

    // Colours (§Y...§!) stay in: the page draws them.
    function text(key, c, level = 0) {
      const raw = loc[key];
      return raw === undefined ? '' : fill(raw, c, level);
    }
    function fill(raw, c, level = 0) {
      if (!/[$[£]/.test(raw)) return raw;
      return raw
        .replace(/\$([\w.\-]+)(?:\|[^$]*)?\$/g, (m, k) => (level < 4 && loc[k] !== undefined ? text(k, c, level + 1) : m))
        .replace(/£[\w]+\s?/g, '')
        .replace(/\[([^\][]+)\]/g, (m, code) => {
          if (!W) return m;
          const at = c || new Ctx(tag, tag, tag, null);
          if (code[0] === '!') return tipOf(code.slice(1), at);
          if (code[0] === '?') {
            const [name, form = ''] = code.slice(1).split('|'), ask = /^(.+)\.(Get\w+)$/.exec(name);
            const n = valueOf(asReader(ask ? ask[1] : name), at);
            if (!ask) return n === null || n === undefined ? '?' : typeof n === 'number' ? figure(n, form) : text(n) || n;
            return /^GetToken/.test(ask[2]) ? text(n) || String(n) : n || ask[2] in (play.scriptedTexts || NOTHING) ? named(ask[2], n, m, at, level) : '?';  // nothing is kept there yet
          }
          const parts = code.split('.'), what = parts.pop();
          let s = at.s;
          if (parts.length) { const to = scopeKey(parts.join('.')); s = to ? to(at) : undefined; }
          return named(what, s, m, at, level);
        });
    }
    // What a scope is called: [ROOT.GetName], or a text that the mod chooses by script, [ROOT.GetMyText].
    function named(what, s, m, at, level) {
          if (what in (play.scriptedTexts || {})) {
            const c = s === undefined || s === null || s === at.s ? at : into(at, s), pick = level < 6 && chosen(what).find(o => !o.when || o.when(c) === true);
            return pick ? text(pick.key, c, level + 1) || (loc[pick.key] === undefined ? pick.key : '') : '';
          }
          if (/^GetDate/.test(what)) return showDate(W.day);
          if (s === undefined || s === null || s === 0) return m;
          const own = landlord({ s });
          if (/^GetName/.test(what)) return scopeName(s);
          if (what === 'GetTag') return own || m;
          if (/^Get(?:Next)?Flag$/.test(what)) return own ? `@${own}` : m;
          if (/^GetAdjective/.test(what)) return text(`${own}_ADJ`) || countryName(own);
          if (/^GetLeader/.test(what)) return (leaderOf(own) || {}).name || T('Lider');
          if (/^GetRulingParty|^GetRulingIdeology/.test(what)) return ideologyName(country(own).gov);
          if (/^GetFactionName/.test(what)) return country(own).fac || m;
          if (/^GetYear/.test(what)) return String(dateOf(W.day)[0]);
          return m;
    }
    const chosen = once(id => all(parse(play.scriptedTexts[id]), 'text').map(e => ({ when: find(e.v, 'trigger') ? conditions(get(e.v, 'trigger')) : null, key: get(e.v, 'localization_key', get(e.v, 'localisation_key', '')) })));
    // A number as the text wants it: |2 decimals, |% a share, |+ green above zero, |- red above zero, |= with its sign, |* in thousands, |Y a colour.
    function figure(n, form) {
      const digits = /\d/.exec(form), part = form.includes('%') && !form.includes('%%');
      let v = part ? n * 100 : n, end = form.includes('%') ? '%' : '';
      if (form.includes('*')) for (const [size, letter] of [[1e9, 'B'], [1e6, 'M'], [1e3, 'K']]) if (Math.abs(v) >= size) { v /= size; end = letter + end; break; }
      const good = form.includes('+') ? n > 0 : form.includes('-') ? n < 0 : null, colour = good === null ? (/[A-Z]/.exec(form) || [''])[0] : n === 0 ? 'Y' : good ? 'G' : 'R';
      const s = `${n > 0 && /[+=-]/.test(form) ? '+' : ''}${digits ? v.toFixed(Number(digits[0])) : Math.round(v * 100) / 100}${end}`;
      return colour ? `\u00a7${colour}${s}\u00a7!` : s;
    }
    const plain = (s) => String(s || '').replace(/§./g, '').replace(/@[A-Z][A-Z0-9]{2}\b ?/g, '');  // without colours and flags

    /* ----- scopes, numbers and variables */

    function scopeKey(key) {
      if (/^var:.*\./i.test(key)) {  // var:global.x, var:ROOT.x and var:FROM.x.owner: whose variable it is stands before its name
        const words3 = key.slice(4).split('.');
        let i = 0;
        while (i < words3.length - 1 && (/^global$/i.test(words3[i]) || scopeKey(words3[i]))) i++;
        if (i) {
          const v = number(words3.slice(0, i + 1).join('.')), next = i + 1 < words3.length ? scopeKey(words3.slice(i + 1).join('.')) : null;
          if (typeof v !== 'function' || (i + 1 < words3.length && !next)) return null;
          return (c) => { const s = v(c); return s === null || s === undefined ? undefined : next ? next(into(c, s)) : s; };
        }
      }
      if (key.includes('.')) {
        // FROM.FROM is who sent the sender, and ROOT.FROM.FROM is the same one.
        const words4 = key.split('.'), long = words4.length > 1 && /^(?:root|this)$/i.test(words4[0]) && /^from$/i.test(words4[1]) ? words4.slice(1) : words4, names = long.map(x => x.toUpperCase());
        let senders = 0;
        while (names[senders] === 'FROM') senders++;
        const steps = long.slice(senders).map(scopeKey);
        if (steps.some(s => !s)) return null;
        return (c) => {
          let at = c, s;
          if (senders) { s = senders === 1 ? c.f : c.more[senders - 2]; if (s === undefined) return s; at = into(c, s); }
          for (let i = 0; i < steps.length; i++) {
            s = steps[i](at);
            if (s === undefined || s === null) return s;
            at = names[senders + i] === 'PREV' && at.p ? at.p : into(at, s);
          }
          return s;
        };
      }
      switch (key.toUpperCase()) {
        case 'ROOT': return c => c.r;
        case 'THIS': return c => c.s;
        case 'PREV': return c => (c.p ? c.p.s : c.s);
        case 'FROM': return c => c.f;
        case 'OWNER': return landlord;
        case 'CONTROLLER': return c => (typeof c.s === 'number' ? holder(c.s) || undefined : landlord(c));
        case 'CAPITAL': case 'CAPITAL_SCOPE': return c => { const t = landlord(c), cap = country(t).cap; return stateOf(cap) ? cap : ownedBy(t)[0]; };
        case 'OVERLORD': return c => here(c).lord || undefined;
        case 'FACTION_LEADER': return c => { const f = W.fac[here(c).fac]; return f ? f.lead : undefined; };
        default:
      }
      if (key.startsWith('event_target:')) { const n = key.slice(13); return (c) => ((c || NOTHING).o && c.o.tg && n in c.o.tg ? c.o.tg[n] : W.tgt[n]); }
      if (key.startsWith('var:')) { const v = number(key.slice(4)); return typeof v === 'function' ? (c) => { const s = v(c); return s === null ? undefined : s; } : () => v; }
      if (isTag(key)) return () => key;
      if (key.startsWith('mio:')) { const id = key.slice(4); return (c) => { const t = c && landlord(c); return t && (play.orgs || NOTHING)[id] !== undefined && orgsOf(t).includes(id) ? thing('mio', t, id) : undefined; }; }
      if (key.startsWith('sp:')) { const id = key.slice(3); return c => (c && landlord(c) ? thing('spp', landlord(c), id) : undefined); }
      if (play.characters && play.characters[key] !== undefined) return c => (c && landlord(c) && country(landlord(c)).men[key] ? thing('man', landlord(c), key) : undefined);
      if (/^\d+$/.test(key)) {
        const id = Number(key);
        if (!statesKnown || baseStates.has(id)) return () => id;
        const text = T('Bu numarada eyalet yok: {0}', id);  // of a map that is not here
        return () => { problem(text); return id; };
      }
      return null;
    }

    const READ = {
      political_power: c => minded(c, x => x.pp), stability: c => known(c, (x, t) => stability(t)), war_support: c => known(c, (x, t) => warSupport(t)),
      manpower: c => known(c, (x, t) => menOf(t)), num_of_factories: c => minded(c, (x, t) => factoriesOf(t).all),
      num_of_civilian_factories: c => minded(c, (x, t) => factoriesOf(t).civ), num_of_military_factories: c => minded(c, (x, t) => factoriesOf(t).mil),
      num_of_naval_factories: c => minded(c, (x, t) => factoriesOf(t).nav), threat: () => W.threat / 100,
      num_owned_controlled_states: c => (statesKnown ? ownedBy(landlord(c)).filter(id => !stateOf(id).con).length : null), num_controlled_states: c => (statesKnown ? heldBy(landlord(c)).length : null),
      surrender_progress: c => losing(c),
      command_power: c => minded(c, x => x.cp), date: () => W.day,
    };
    const READ_AT = {
      modifier: (c, k) => mod(landlord(c), k), party_popularity: (c, k) => (here(c).pop[groupOf(k)] || 0) / 100,
      building_level: (c, k) => { const s = typeof c.s === 'number' ? stateOf(c.s) : null; return s ? storeys(s, k) : null; },
      non_damaged_building_level: (c, k) => { const s = typeof c.s === 'number' ? stateOf(c.s) : null; return s ? sound(s, k) : null; },
      damaged_building_level: (c, k) => { const s = typeof c.s === 'number' ? stateOf(c.s) : null; return s ? (s.b[k] || 0) - sound(s, k) : null; },
      resource: (c, k) => (statesKnown ? resourcesOf(landlord(c))[k] || 0 : null), resource_produced: (c, k) => READ_AT.resource(c, k),
    };
    // Where a variable is kept: with a country or state, with the whole world (global.x) or only in this script.
    function place(name) {
      let key = String(name).replace(/^var:/, '').replace(/\?.*$/, ''), at = null, world = false;
      const dot = key.lastIndexOf('.');
      if (dot > 0) {
        if (/^global$/i.test(key.slice(0, dot))) { world = true; key = key.slice(dot + 1); }
        else if ((at = scopeKey(key.slice(0, dot)))) key = key.slice(dot + 1);
      }
      const context = (c) => (at ? into(c, at(c)) : c);
      return {
        key, at, world, context,
        read(c) {
          if (world) return W.gv;
          if (!at && (key in c.t || `${key}^` in c.t)) return c.t;
          const { s } = context(c);
          return typeof s === 'string' ? (s.length > 3 ? boxOfThing(s) : country(s)).v : (stateOf(s) || {}).v || NONE;
        },
        write(c) {  // the sums of modifiers are thrown away here: read what the new value needs before
          if (world) { if (moving) { modifiers.clear(); stir(); } return W.gv; }
          const { s } = context(c);
          if (typeof s === 'string') { if (s.length > 3) return boxOfThing(s, true).v; if (moving) { touch(s); stir(); } return country(s).v; }
          const x = writeState(s);
          if (moving) stir();
          return x ? x.v || (x.v = {}) : {};
        },
      };
    }
    /* Sums written out: { value = x multiply = 2 if = { limit = { value = y greater_than = 4 } add = 1 } }.
       Every word works on what has been counted so far; what cannot be known makes the whole sum unknown. */
    const bit = (x) => (x ? 1 : 0);
    const MATH = {
      value: (a, b) => b, add: (a, b) => a + b, subtract: (a, b) => a - b, multiply: (a, b) => a * b, divide: (a, b) => (b ? a / b : 0), mod: (a, b) => (b ? a % b : 0), modulo: (a, b) => (b ? a % b : 0),
      pow: (a, b) => a ** b, root: (a, b) => (b ? a ** (1 / b) : 0), min: Math.min, max: Math.max, log: (a, b) => (a > 0 && b > 0 && b !== 1 ? Math.log(a) / Math.log(b) : 0), atan2: Math.atan2,
      less_than: (a, b) => bit(a < b), greater_than: (a, b) => bit(a > b), less_than_or_equals: (a, b) => bit(a <= b), greater_than_or_equals: (a, b) => bit(a >= b), equals: (a, b) => bit(a === b), not_equals: (a, b) => bit(a !== b),
      and: (a, b) => bit(a && b), or: (a, b) => bit(a || b), xor: (a, b) => bit(!a !== !b),
    };
    const MATH_ALONE = { round: Math.round, sin: Math.sin, cos: Math.cos, tan: Math.tan, atan: Math.atan, abs: Math.abs, floor: Math.floor, ceil: Math.ceil, not: a => bit(!a) };
    function sumOf(ast) {
      const steps = [];
      for (const { k, v } of ast) {
        if (k === 'tooltip') continue;
        if (MATH_ALONE[k]) steps.push(MATH_ALONE[k]);
        else if (MATH[k]) { const n = number(v), f = MATH[k]; steps.push((a, c) => { const b = Number(valueOf(n, c) ?? NaN); return Number.isNaN(b) ? null : f(a, b); }); }
        else if (k === 'clamp') { const lo = number(get(v, 'min', '-2147483')), hi = number(get(v, 'max', '2147483')); steps.push((a, c) => clamp(a, valueOf(lo, c), valueOf(hi, c))); }
        else if (k === 'lerp') { const to = number(get(v, 'to', '0')), by = number(get(v, 'alpha', '0')); steps.push((a, c) => a + (valueOf(to, c) - a) * clamp(valueOf(by, c), 0, 1)); }
        else if (k === 'if') {
          // `else` stands inside its `if` once it is read.
          const own = [[number(get(v, 'limit', '1')), number(without(v, 'limit', 'else_if', 'else'))], ...v.filter(e => e.k === 'else_if' || e.k === 'else').map(e => [e.k === 'else' ? 1 : number(get(e.v, 'limit', '1')), number(without(e.v, 'limit'))])];
          steps.push((a, c) => { for (const [when, then] of own) { const x = typeof when === 'function' ? when(c, a) : when; if (x === null) return null; if (x) return typeof then === 'function' ? then(c, a) : then; } return a; });
        } else if (k === 'every_collection') {
          const list = collection(find(v, 'input') ? get(v, 'input') : `collection:${get(v, 'named_collection', '')}`), body = number(without(v, 'named_collection', 'input'));
          steps.push((a, c) => { const all = list(c); if (!all) return null; let n = a; for (const s of all) { const x = into(c, s); x.t.element_value = s; n = body(x, n); if (n === null) return null; } return n; });
        } else { problem(T('Sayı hesabında bilinmeyen sözcük: {0}', k)); return never; }
      }
      return (c, start = 0) => { let a = start; for (const s of steps) { a = s(a, c); if (a === null) return null; } return a; };
    }
    // A list of a script, or one that the game keeps under that name.
    const listOf = (at, c) => {
      const k = `${at.key}^`, own = (!at.at && !at.world && k in c.t ? c.t : at.read(c))[k];
      if (own) return own;
      const kept = (at.world ? WORLD_ARRAYS : GAME_ARRAYS)[at.key];
      return (kept && kept(at.context(c))) || NONE;
    };
    const opened = new Set();
    function saidBy(v) {
      if (v.startsWith('constant:')) { const x = (play.constants || NOTHING)[v.slice(9)]; if (x === undefined) problem(T('Modda böyle bir sabit yok: {0}', v)); return x === undefined ? never : number(x); }
      if (v.startsWith('mtth:')) { const x = (play.chances || NOTHING)[v.slice(5)]; if (x === undefined) problem(T('Modda böyle bir olasılık yok: {0}', v)); return x === undefined ? never : compiled(v, () => weight(parse(x), 1)); }
      return never;
    }
    // A constant stays a number; a name becomes a function that reads it.
    function number(v) {
      if (typeof v === 'number') return v;
      if (isNumber(v)) return Number(v);
      if (isList(v)) return v.length && v.every(e => e.k) ? sumOf(v) : never;
      if (v.startsWith('token:')) { const name = v.slice(6); return () => name; }  // the name of an idea, a focus or an ideology as a value
      if (/^(?:constant|mtth):/.test(v)) {  // one that is made of itself has no value
        if (opened.has(v)) { problem(T('Kendi kendini soran değer: {0}', v)); return never; }
        opened.add(v);
        try { return saidBy(v); } finally { opened.delete(v); }
      }
      const cut = v.indexOf('^');
      if (cut > 0) {  // an element of a list, or its length
        const list = place(v.slice(0, cut)), index = v.slice(cut + 1), n = index === 'num' ? null : number(index);
        return (c) => { const items = listOf(list, c); return n === null ? items.length : items[valueOf(n, c)] ?? 0; };
      }
      const { key, at, world, read: box, context } = place(v), or = /\?(-?[\d.]+)$/.exec(v), read = READ[key], sign = key.indexOf('@');
      const special = sign > 0 ? READ_AT[key.slice(0, sign)] : null, part = key.slice(sign + 1);
      return (c) => {
        const x = at ? context(c) : c;
        if (!world && (x.s === undefined || x.s === null)) return null;
        const b = box(c);
        if (key in b) return b[key];
        if (special) return special(x, part);
        if (read && !world) return read(x);
        if (world && READ_WORLD[key]) return READ_WORLD[key]();
        return world ? Number(or ? or[1] : 0) : mod(landlord(x), key) || Number(or ? or[1] : 0);
      };
    }
    const valueOf = (n, c) => (typeof n === 'function' ? n(c) : n);
    // The name of something: as it stands, or the value of a variable that holds one.
    const spelled = (v) => { if (typeof v !== 'string' || !v.startsWith('var:')) return () => v; const n = number(v.slice(4)); return c => String(valueOf(n, c) || ''); };
    const check = (op, read, v) => {
      const f = COMPARE[op] || COMPARE['='], n = number(v);
      return (c) => { const a = read(c), b = valueOf(n, c); return a === null || a === undefined || b === null ? null : f(a, b); };
    };
    const yesNo = (v, read) => { const want = v !== 'no'; return (c) => { const a = read(c); return a === null || a === undefined ? null : a === want; }; };

    // `v` names a country: a tag or a scope such as FROM.
    const who = (v) => (isList(v) ? null : scopeKey(v)) || (() => undefined);
    const toTag = (v) => { const s = who(v); return (c) => { const x = s(c); return typeof x === 'number' ? (stateOf(x) || {}).owner : x; }; };

    /* ----- conditions */

    const flagOn = (box, v) => {
      if (!isList(v)) { return c => { const f = box(c)[v]; return Boolean(f) && (!f.u || f.u > W.day); }; }
      const name = get(v, 'flag', ''), val = find(v, 'value'), days = find(v, 'days'), date = find(v, 'date');
      return (c) => {
        const f = box(c)[name];
        if (!f || (f.u && f.u <= W.day)) return false;
        if (val && !COMPARE[val.op](f.v, Number(val.v))) return false;
        if (days && !COMPARE[days.op](W.day - f.d, Number(days.v))) return false;
        return !date || COMPARE[date.op](f.d, dayOf(date.v));
      };
    };
    const stateBox = (c) => (stateOf(c.s) || { fl: {} }).fl;
    const atWar = (a, b) => { const x = peek(a), y = peek(b); return Boolean((x && x.wars.includes(b)) || (y && y.wars.includes(a))); };
    const wars = (c) => { const t = landlord(c), x = peek(t); return x && x.wars.length ? true : sure(t) ? false : null; };
    const inFaction = (c) => { const t = landlord(c), x = peek(t); return x && x.fac ? true : sure(t) ? false : null; };
    const subject = (c) => { const t = landlord(c), x = peek(t); return x && x.lord ? true : sure(t) || (x && x.aut === 'autonomy_free') ? false : null; };
    // Whether a war was begun or suffered; null where no war is known of.
    const warKind = (c, began) => { const x = here(c), any = wars(c); return any ? x.wars.some(t => Boolean(x.agg[t]) === began) : any; };
    const losing = (c) => { const t = landlord(c); return warKnown && (sure(t) || country(t).wars.length) ? clamp(country(t).out ? 1 : lostShare(t) / limitOf(t), 0, 1) : t === tag ? 0 : null; };
    const gaveUp = (c) => { const t = landlord(c); return country(t).out ? true : sure(t) ? false : null; };
    // Compliance and resistance of a state: none at home, unknown under foreign rule until a script sets it.
    const temper = (id, key) => { const s = stateOf(id); if (!s || s.made) return null; return s[key] ?? (taken(s) || s.cores.includes(holder(id)) ? 0 : null); };
    const truce = (a, b) => [[a, b], [b, a]].some(([x, y]) => { const until = (peek(x) || { v: {} }).v[`truce@${y}`]; return until !== undefined && until > W.day; });
    // The other side of a civil war.
    const rivalOf = (t) => { const c = peek(t); if (!c) return ''; if (c.was) return atWar(t, c.was) ? c.was : ''; return c.wars.find(x => (peek(x) || {}).was === t) || ''; };
    const variableTest = (v) => {
      // The other side may be a scope as well: { global.host = THIS }.
      const check = (op, read, v) => { const f = COMPARE[op] || COMPARE['='], n = scoped(v); return (c) => { const a = read(c), b = valueOf(n, c); return a === null || a === undefined || b === null || b === undefined ? null : f(a, b); }; };
      const name = get(v, 'var');
      if (name !== undefined) {
        const e = find(v, 'value') || { v: '0', op: '=' };
        return check(COMPARE[get(v, 'compare')] ? get(v, 'compare') : e.op === '=' ? '>=' : e.op, asReader(name), e.v);
      }
      const tests = (isList(v) ? v : []).filter(e => e.k && e.k !== 'tooltip').map(e => check(e.op, asReader(e.k), e.v));
      return c => tests.every(t => t(c));
    };
    const scopesInList = (v, any, plainValues) => {
      const at = place(get(v, 'array', '')), value = get(v, 'value', 'v'), index = get(v, 'index', 'i'), test = conditions(without(v, 'array', 'value', 'index', 'tooltip'));
      return (c) => { let i = 0; for (const s of items(at, c)) { c.t[index] = i++; if (plainValues) c.t[value] = s; if ((test(plainValues ? c : into(c, s)) === true) === any) return any; } return !any; };
    };
    const asReader = (name) => { const n = number(name); return c => valueOf(n, c); };

    const COUNTRY_LISTS = {
      country: () => everyCountry(), other_country: c => everyCountry().filter(t => t !== landlord(c)), possible_country: () => play.tags || [],
      enemy_country: c => here(c).wars, subject_country: c => Object.keys(W.c).filter(t => W.c[t].lord === landlord(c)),
      allied_country: c => { const f = W.fac[here(c).fac]; return f ? f.in.filter(t => t !== landlord(c)) : []; },
      faction_member: c => { const f = W.fac[here(c).fac]; return f ? f.in : []; },
      neighbor_country: c => (ground ? bordersOf(landlord(c)).land : null), occupied_country: c => { const t = landlord(c); return statesKnown ? [...new Set(heldBy(t).map(id => stateOf(id).owner))].filter(x => x !== t) : null; },
    };
    const STATE_LISTS = {
      owned_state: c => ownedBy(landlord(c)), controlled_state: c => heldBy(landlord(c)), owned_controlled_state: c => ownedBy(landlord(c)).filter(id => !stateOf(id).con),
      core_state: c => { const t = landlord(c); return [...baseStates.keys()].filter(id => stateOf(id).cores.includes(t)); },
      state: () => (statesKnown ? [...baseStates.keys()] : null), neighbor_state: c => (ground && nearTo.get(c.s)) || null,
      occupied_state: c => heldBy(landlord(c)).filter(id => stateOf(id).owner !== landlord(c)),
    };
    Object.assign(COUNTRY_LISTS, {
      guaranteed_country: c => Object.keys(here(c).v).filter(k => k.startsWith('guarantee@')).map(k => k.slice(10)), subject_countries: c => COUNTRY_LISTS.subject_country(c),
      claimant: c => (stateOf(c.s) || NOTHING).clm || NONE, country_with_core: c => (stateOf(c.s) || { cores: NONE }).cores,
      home_area_neighbor_country: (c) => { if (!ground) return null; const t = landlord(c), out = new Set(); for (const id of homeArea(t)) for (const x of nearTo.get(id) || NONE) if (stateOf(x).owner !== t) out.add(stateOf(x).owner); out.delete(''); return [...out]; },
    });
    const LISTS = { ...COUNTRY_LISTS, ...STATE_LISTS };
    const everyCountry = () => { ownedBy(tag); const out = new Set(owned.keys()); for (const t in W.c) if (exists(t) === true) out.add(t); out.delete(''); return [...out]; };
    // [how it begins, the list, words that belong to the list and not to what is asked of it]
    const listKey = (key, starts, v) => {
      for (const s of starts) if (key.startsWith(s)) { const name = key.slice(s.length), list = LISTS[name], made = v && MADE_LISTS[name]; if (list) return [s, list, NONE]; if (made) return [s, made[1](v), made[0]]; }
      return null;
    };
    // Places as the map files tell them: which continent or strategic region a state lies in. '' for none, null without a map.
    const placesIn = {};
    function lies(kind, id) {
      let m = placesIn[kind];
      if (!m) { m = placesIn[kind] = new Map(); for (const [name, ids] of Object.entries((play.places || NOTHING)[kind] || NOTHING)) for (const x of ids) m.set(x, name); }
      return m.size ? m.get(id) ?? '' : null;
    }
    let provinceHomes = null;
    const stateWith = (p) => { if (!provinceHomes) { provinceHomes = new Map(); for (const s of baseStates.values()) if (!s.ours) { for (const x of s.p ? splitOnce(s.p) : NONE) provinceHomes.set(Number(x), s.id); for (const [x] of s.tw || NONE) if (!provinceHomes.has(Number(x))) provinceHomes.set(Number(x), s.id); } } return provinceHomes.get(Number(p)) || 0; };
    // What a battalion is called: its own name, its group, its categories.
    const unitWords = once(id => new Set([id, ...(((play.units || NOTHING)[id] || NOTHING).cat || NONE)]));
    const homeTag = (t) => (peek(t) || NOTHING).was || t;  // the original tag
    const kin = (t) => everyCountry().filter(x => homeTag(x) === homeTag(t));
    const seatOf = (t) => { const { cap } = country(t); return stateOf(cap) ? cap : ownedBy(t)[0]; };
    // The states that hang together with the capital.
    const homeArea = (t) => { const first = seatOf(t), seen = new Set(first ? [first] : NONE); for (const id of seen) for (const x of nearTo.get(id) || NONE) if (stateOf(x).owner === t) seen.add(x); return seen; };
    // Lists that take words of their own: any_country_of = { target = { SWE NOR } ... }
    const namedUnder = (v, key) => { const e = find(v, key), list = e ? words(e.v).map(scoped) : NONE; return c => list.map(x => valueOf(x, c)).filter(x => x !== undefined && x !== null && x !== ''); };
    const kinOf = (v) => { const list = namedUnder(v, 'target'); return c => [...new Set(list(c).flatMap(kin))]; };
    const others = (list) => (c) => list(c).filter(t => t !== landlord(c));
    const MADE_LISTS = {
      country_with_original_tag: [['original_tag_to_check'], v => { const t = toTag(get(v, 'original_tag_to_check', 'THIS')); return c => (t(c) ? kin(t(c)) : NONE); }],
      country_of: [['target'], v => namedUnder(v, 'target')], other_country_of: [['target'], v => others(namedUnder(v, 'target'))], state_of: [['target'], v => namedUnder(v, 'target')],
      country_with_original_tag_of: [['target'], kinOf], other_country_with_original_tag_of: [['target'], v => others(kinOf(v))],
      state_in: [['array', 'continent', 'ai_area', 'strategic_region'], (v) => {
        const at = find(v, 'array') ? place(get(v, 'array')) : null, kind = find(v, 'continent') ? 'continent' : find(v, 'strategic_region') ? 'region' : '', n = number(get(v, 'strategic_region', '0')), name = get(v, 'continent', '');
        return (c) => { if (at) return items(at, c); const all = (play.places || NOTHING)[kind]; return all && Object.keys(all).length ? all[kind === 'region' ? valueOf(n, c) : name] || NONE : null; };
      }],
      collection_element: [['input', 'collection', 'count'], v => collection(get(v, 'input', get(v, 'collection', 'game:scope')))],
    };
    /* A collection: where it begins, and what is done with every part of it in turn. Null where a word is not known. */
    const GATHER = {
      faction_members: c => { const f = W.fac[here(c).fac]; return f ? f.in : [landlord(c)]; }, owned_states: c => ownedBy(landlord(c)), controlled_states: c => heldBy(landlord(c)), core_states: c => STATE_LISTS.core_state(c),
      country_and_all_subjects: c => { const out = [landlord(c)]; for (const t of out) for (const x in W.c) if (W.c[x].lord === t && !out.includes(x)) out.push(x); return out; }, subjects: c => COUNTRY_LISTS.subject_country(c),
    };
    const ALL_OF = { scope: c => [c.s], all_countries: () => everyCountry(), all_states: () => (statesKnown ? [...baseStates.keys()] : null), all_majors: () => greatOnes(), all_possible_countries: () => play.tags || everyCountry() };
    function collection(v, level = 0) {
      const from = isList(v) ? get(v, 'input', 'game:scope') : v, name = isList(from) ? '' : String(from), known = (play.collections || NOTHING)[name.replace(/^collection:/, '')], short = name.replace(/^(game|country|state):/, '');
      const to = name && !ALL_OF[short] && !GATHER[short] && known === undefined ? scopeKey(name) : null;
      const first = isList(from) && level < 9 ? collection(from, level + 1) : ALL_OF[short] || GATHER[short] || (known !== undefined && level < 9 ? collection(parse(known), level + 1) : to ? c => [to(c)].filter(x => x !== undefined && x !== null) : never);
      const steps = (isList(v) ? [...get(v, 'operators', NONE), ...all(v, 'limit')] : NONE).map((e) => {
        const word = e.k || e.v;
        if (word === 'limit') { const when = conditions(e.v); return c => (when(c) === true ? [c.s] : NONE); }
        if (word === 'is_core_of' || word === 'is_not_core_of') { const t = toTag(e.v), want = word === 'is_core_of'; return c => ((stateOf(c.s) || { cores: NONE }).cores.includes(t(c)) === want ? [c.s] : NONE); }
        return GATHER[word] || never;
      });
      return (c) => { let list = first(c); for (const s of steps) { if (!list) return null; const next = []; for (const x of list) { const more = s(into(c, x)); if (!more) return null; next.push(...more); } list = next; } return list; };
    }
    // The lists that the game itself keeps: `array = owned_states`, `global.majors^num`.
    const greatOnes = () => everyCountry().filter(t => { const f = country(t).v.major; return f === undefined ? isGreat(t) : Boolean(f); });
    const GAME_ARRAYS = {
      owned_states: GATHER.owned_states, controlled_states: GATHER.controlled_states, core_states: GATHER.core_states, owned_controlled_states: c => STATE_LISTS.owned_controlled_state(c),
      faction_members: c => COUNTRY_LISTS.faction_member(c), allies: c => COUNTRY_LISTS.faction_member(c), subjects: c => COUNTRY_LISTS.subject_country(c), enemies: c => here(c).wars, neighbors: c => bordersOf(landlord(c)).land,
      neighbors_owned: c => [...new Set(ownedBy(landlord(c)).flatMap(id => nearTo.get(id) || NONE).map(id => stateOf(id).owner))].filter(t => t && t !== landlord(c)),
      occupied_countries: c => COUNTRY_LISTS.occupied_country(c) || NONE, enemies_of_allies: c => [...new Set(COUNTRY_LISTS.allied_country(c).flatMap(t => country(t).wars))], potential_and_current_enemies: c => [...new Set([...here(c).wars, ...(W.just[landlord(c)] ? [W.just[landlord(c)].on] : NONE)])],
      core_countries: c => (stateOf(c.s) || { cores: NONE }).cores, researched_techs: c => Object.keys(here(c).tech), exiles: c => Object.keys(W.c).filter(t => W.c[t].host === landlord(c)),
      ...Object.fromEntries([['army_leaders', 'land'], ['navy_leaders', 'sea']].map(([k, kind]) => [k, (c) => { const t = landlord(c), { gen } = country(t); return Object.keys(gen).filter(id => gen[id].k === kind).map(id => thing('man', t, id)); }])),
    };
    const WORLD_ARRAYS = { countries: () => everyCountry(), states: () => [...baseStates.keys()].filter(Boolean), majors: () => greatOnes(), ideology_groups: () => ideologies };

    const resourceNames = [...new Set([...(play.resources || []), ...(play.states || []).flatMap(s => Object.keys(s.r || {}))])];
    const BUILDING_KEYS = new Set([...Object.keys(BUILDINGS), ...Object.keys(play.buildings || {})]);
    const TRIGGERS = {
      always: v => { const r = v !== 'no'; return () => r; },
      AND: v => conditions(v), hidden_trigger: v => conditions(v), custom_trigger_tooltip: v => conditions(without(v, 'tooltip')),
      custom_override_tooltip: v => conditions(without(v, 'tooltip')),
      OR: (v) => {
        const tests = v.map(condition);
        return (c) => { let r = false; for (const t of tests) { const x = t(c); if (x) return true; if (x === null) r = null; } return r; };
      },
      NOT: (v) => {  // true when none of them holds
        const tests = v.map(condition);
        return (c) => { let r = true; for (const t of tests) { const x = t(c); if (x) return false; if (x === null) r = null; } return r; };
      },
      count_triggers: (v) => {
        const need = Number(get(v, 'amount', '1')), tests = without(v, 'amount').map(condition);
        return (c) => { let n = 0, maybe = 0; for (const t of tests) { const x = t(c); if (x) n++; else if (x === null) maybe++; } return n >= need ? true : n + maybe >= need ? null : false; };
      },
      tag: v => { const t = toTag(v); return c => landlord(c) === t(c); },
      original_tag: v => { const t = toTag(v); return c => { const x = landlord(c), y = t(c); return x === y || (peek(x) || {}).was === y; }; },
      is_ai: v => yesNo(v, c => !byHand(landlord(c))),
      date: (v, op) => { const d = dayOf(v), f = COMPARE[op]; return () => f(W.day, d); },
      has_start_date: (v, op) => { const d = dayOf(v), f = COMPARE[op]; return () => f(W.start, d); },
      threat: (v, op) => check(op, () => W.threat / 100, v),
      has_completed_focus: v => c => (landlord(c) === tag ? Boolean(country(tag).done[v]) : peek(landlord(c)) && peek(landlord(c)).done[v] ? true : full ? false : null),
      has_focus_tree: v => c => { const t = landlord(c); if (t !== tag && !full) return null; const { id } = groveOf(t); return !id || id === v; },
      focus_progress: v => { const p = find(v, 'progress') || { op: '>', v: '0' }, id = get(v, 'focus'); return c => minded(c, (x, t) => (x.done[id] ? COMPARE[p.op](1, Number(p.v)) : COMPARE[p.op]((mindOf(t).focus && mindOf(t).focus.id === id ? mindOf(t).focus.p / mindOf(t).focus.need : 0), Number(p.v)))); },
      has_government: v => { const g = groupOf(v), t = isTag(v) || scopeKey(v) ? toTag(v) : null; return (c) => { const a = here(c).gov; if (!a) return null; return t ? a === country(t(c)).gov : a === g; }; },
      has_idea: v => { const list = words(v).map(spelled); return c => { const x = here(c).ideas; const r = list.every(i => i(c) in x); return r || full || landlord(c) === tag ? r : null; }; },
      has_country_flag: v => flagOn(c => here(c).fl, v), has_global_flag: v => flagOn(() => W.gf, v), has_state_flag: v => flagOn(stateBox, v),
      has_war: v => yesNo(v, wars), has_offensive_war: v => yesNo(v, c => warKind(c, true)), has_defensive_war: v => yesNo(v, c => warKind(c, false)),
      has_offensive_war_with: v => { const t = toTag(v); return c => { const x = t(c); return atWar(landlord(c), x) ? Boolean(here(c).agg[x]) : sure(landlord(c)) ? false : null; }; }, has_defensive_war_with: v => { const t = toTag(v); return c => { const x = t(c); return atWar(landlord(c), x) ? !here(c).agg[x] : sure(landlord(c)) ? false : null; }; },
      has_war_with: v => { const t = toTag(v); return (c) => { const a = landlord(c), b = t(c); return atWar(a, b) ? true : sure(a) || sure(b) ? false : null; }; },
      has_war_together_with: v => { const t = toTag(v); return c => { const x = here(c), y = peek(t(c)); return Boolean(y) && x.wars.some(w => y.wars.includes(w)); }; },
      is_in_faction: v => yesNo(v, inFaction),
      is_in_faction_with: v => { const t = toTag(v); return (c) => { const x = here(c), y = peek(t(c)); return x.fac && y && y.fac === x.fac ? true : sure(landlord(c)) || sure(t(c)) ? false : null; }; },
      is_faction_leader: v => yesNo(v, (c) => { const f = W.fac[here(c).fac]; return f ? f.lead === landlord(c) : inFaction(c); }),
      is_subject: v => yesNo(v, subject), is_puppet: v => yesNo(v, subject),
      is_subject_of: v => { const t = toTag(v); return c => (subject(c) === null ? null : here(c).lord === t(c)); },
      is_puppet_of: v => TRIGGERS.is_subject_of(v),
      has_subject: v => { const t = toTag(v); return c => { const x = peek(t(c)); return x && x.lord === landlord(c) ? true : sure(landlord(c)) || sure(t(c)) ? false : null; }; },
      exists: v => yesNo(v, c => exists(landlord(c))), country_exists: v => { const t = toTag(v); return c => exists(t(c)); },
      has_stability: (v, op) => check(op, READ.stability, v), has_war_support: (v, op) => check(op, READ.war_support, v),
      has_political_power: (v, op) => check(op, READ.political_power, v), has_command_power: (v, op) => check(op, READ.command_power, v), command_power: (v, op) => check(op, READ.command_power, v),
      political_power_daily: (v, op) => check(op, c => minded(c, (x, t) => politicalPower(t).daily), v),
      has_manpower: (v, op) => check(op, READ.manpower, v),
      has_army_experience: (v, op) => check(op, c => minded(c, x => x.xp[0]), v), has_navy_experience: (v, op) => check(op, c => minded(c, x => x.xp[1]), v), has_air_experience: (v, op) => check(op, c => minded(c, x => x.xp[2]), v),
      has_equipment: v => { const list = (v || []).filter(e => e.k).map(e => check(e.op, c => (kinds.has(e.k) ? mine(c, x => inStock(x, e.k)) : null), e.v)); return c => { let sure = true; for (const f of list) { const r = f(c); if (r === false) return false; if (r === null) sure = false; } return sure ? true : null; }; },
      has_army_size: v => { const e = find(v, 'size') || { op: '>', v: '0' }, type = get(v, 'type', ''); return check(e.op, type ? c => { const n = armySize(c); return n ? armyOfType(landlord(c), type) : n; } : armySize, e.v); },
      divisions_in_state: (v) => { const id = find(v, 'state') ? who(get(v, 'state')) : null, type = get(v, 'type', get(v, 'unit', '')), e = find(v, 'size') || { op: '>', v: '0' }; return check(e.op, c => { const at = id ? id(c) : c.s; return warKnown && typeof at === 'number' ? postedAt(at).reduce((n, [t, a]) => n + (t === landlord(id ? c : c.p || c) ? countOf(t, a.d, type ? [type] : NONE) : 0), 0) : null; }, e.v); },
      fighting_army_strength_ratio: v => { const t = toTag(get(v, 'tag', '')), e = find(v, 'ratio') || { op: '>', v: '1' }; return check(e.op, (c) => { const a = landlord(c), b = t(c); return sure(a) && sure(b) ? powerOf(a) / Math.max(0.1, powerOf(b)) : null; }, e.v); },
      alliance_strength_ratio: (v, op) => check(op, (c) => { const t = landlord(c), foe = here(c).wars[0]; return foe && sure(t) ? strengthWith(t, foe) / Math.max(0.1, strengthWith(foe, t)) : null; }, v),
      num_divisions: (v, op) => check(op, armySize, v),
      num_of_factories: (v, op) => check(op, c => (statesKnown ? factoriesOf(landlord(c)).all : null), v),
      num_of_civilian_factories: (v, op) => check(op, c => (statesKnown ? factoriesOf(landlord(c)).civ : null), v),
      num_of_military_factories: (v, op) => check(op, c => (statesKnown ? factoriesOf(landlord(c)).mil : null), v),
      num_of_naval_factories: (v, op) => check(op, c => (statesKnown ? factoriesOf(landlord(c)).nav : null), v),
      num_of_controlled_states: (v, op) => check(op, READ.num_controlled_states, v), num_occupied_states: (v, op) => check(op, c => (statesKnown ? STATE_LISTS.occupied_state(c).length : null), v),
      amount_research_slots: (v, op) => check(op, c => minded(c, x => x.slots), v),
      not_already_hired_except_as: v => c => !person || !Object.keys(here(c).ideas).some(id => { const i = ideaOf(id); return i && i.person === person && i.cat !== v; }),
      has_idea_with_trait: v => c => minded(c, x => Object.keys(x.ideas).some(id => ((ideaOf(id) || {}).traits || NONE).includes(v))),
      amount_taken_ideas: v => { const e = find(v, 'amount') || { op: '>', v: '0' }, cats = [...all(v, 'slots'), ...all(v, 'categories')].flatMap(x => words(x.v)); return check(e.op, c => minded(c, x => Object.keys(x.ideas).filter(id => { const i = ideaOf(id); return i && i.job && (!cats.length || cats.includes(i.cat) || cats.includes((seats.get(i.cat) || {}).group)); }).length), e.v); },
      num_of_available_civilian_factories: (v, op) => check(op, c => (statesKnown ? minded(c, (x, t) => spareFactories(t)) : null), v), num_of_civilian_factories_available_for_projects: (v, op) => TRIGGERS.num_of_available_civilian_factories(v, op),
      has_resources_in_country: v => { const e = find(v, 'amount') || { op: '>', v: '0' }; return check(e.op, c => (statesKnown ? resourcesOf(landlord(c))[get(v, 'resource', '')] || 0 : null), e.v); },
      is_researching_technology: v => c => minded(c, x => x.lab.some(l => l.t === v)),
      has_power_balance: v => { const id = isList(v) ? get(v, 'id', '') : v; return c => id in here(c).bop; },
      power_balance_value: v => { const e = find(v, 'value') || { op: '>', v: '0' }; return check(e.op, (c) => { const b = here(c).bop[get(v, 'id', '')]; return b ? b.v : 0; }, e.v); },
      is_power_balance_in_range: v => {
        const id = get(v, 'id', ''), e = find(v, 'range') || { op: '=', v: '' };
        return (c) => { const b = here(c).bop[id], { ranges = NONE } = bops.get(id) || {}; return Boolean(b) && COMPARE[e.op](ranges.indexOf(rangeOf(id, b.v)), ranges.findIndex(r => r.id === e.v)); };
      },
      is_power_balance_side_active: v => (c) => { const b = here(c).bop[get(v, 'id', '')]; return Boolean(b) && [b.l, b.r].includes(get(v, 'side', '')); },
      has_power_balance_modifier: v => (c) => { const b = here(c).bop[get(v, 'id', '')]; return Boolean(b) && get(v, 'modifier', '') in b.m; },
      has_tech: v => c => { const t = landlord(c), r = words(v).every(x => here(c).tech[x] || (full && t !== tag && techs.has(x) && (techs.get(x).year || 0) <= W.day / 365)); return r ? true : (t === tag ? play.start : full) ? false : null; },
      has_dlc: () => () => W.dlc, is_historical_focus_on: v => yesNo(v, () => W.hist), is_ironman: v => yesNo(v, () => false), is_debug: v => yesNo(v, () => false),
      is_tutorial: v => yesNo(v, () => false), difficulty: (v, op) => check(op, () => 2, v), game_rules_allow_achievements: v => yesNo(v, () => false),
      days_since_capitulated: (v, op) => check(op, c => (here(c).fell ? W.day - here(c).fell : 1e6), v),
      num_researched_technologies: (v, op) => check(op, c => Object.keys(here(c).tech).length, v), can_research: v => c => (landlord(c) === tag ? researchable().includes(v) : null),
      has_doctrine: v => c => Boolean(here(c).tech[v]),
      has_capitulated: v => yesNo(v, gaveUp), surrender_progress: (v, op) => check(op, losing, v),
      is_dynamic_country: v => yesNo(v, c => Boolean(here(c).was)), is_exiled: v => yesNo(v, c => (here(c).host ? true : gaveUp(c))), is_government_in_exile: v => yesNo(v, c => (here(c).host ? true : gaveUp(c))),
      has_civil_war: v => yesNo(v, c => Boolean(rivalOf(landlord(c)))), is_justifying_wargoal_against: v => { const t = toTag(v); return c => Boolean(W.just[landlord(c)]) && W.just[landlord(c)].on === t(c); },
      has_country_leader: (v) => {
        const wants = (isList(v) ? v : [{ k: 'character', v }]).filter(e => ['name', 'character', 'ideology', 'id'].includes(e.k));
        return (c) => { const l = leaderOf(landlord(c)); if (!l) return landlord(c) === tag && play.start ? false : null; return wants.every(e => (e.k === 'ideology' ? l.ideology === e.v || groupOf(e.v) === groupOf(l.ideology || '') : l.name === e.v || l.id === e.v)); };
      },
      has_country_leader_with_trait: v => c => { const l = leaderOf(landlord(c)); return l ? (l.traits || []).includes(v) : null; },
      has_character: v => c => (landlord(c) === tag ? Boolean(country(tag).men[v]) || (play.characters[v] === undefined ? null : false) : full && peek(landlord(c)) ? Boolean(here(c).men[v]) : null),
      has_elections: v => yesNo(v, c => minded(c, x => Boolean(x.elections))),
      owns_state: v => { const id = who(v); return c => (statesKnown ? (stateOf(id(c)) || {}).owner === landlord(c) : null); },
      controls_state: v => { const id = who(v); return c => (statesKnown ? holder(id(c)) === landlord(c) : null); }, has_full_control_of_state: v => TRIGGERS.controls_state(v),
      is_owned_by: v => { const t = toTag(v); return c => ((stateOf(c.s) || {}).made ? null : (stateOf(c.s) || {}).owner === t(c)); },
      is_controlled_by: v => { const t = toTag(v); return c => ((stateOf(c.s) || {}).made ? null : holder(c.s) === t(c)); }, is_fully_controlled_by: v => TRIGGERS.is_controlled_by(v),
      is_owned_and_controlled_by: v => { const own = TRIGGERS.is_owned_by(v); return (c) => { const r = own(c), s = stateOf(c.s); return !s ? null : r ? !s.con : r; }; },
      is_claimed_by: v => { const t = toTag(v); return c => Boolean(stateOf(c.s)) && (stateOf(c.s).clm || NONE).includes(t(c)); }, is_neighbor_of: v => { const t = toTag(v); return c => (ground ? bordersOf(landlord(c)).land.includes(t(c)) : null); },
      is_embargoing: v => { const t = toTag(v); return c => t(c) in (here(c).emb || NOTHING); }, is_embargoed_by: v => { const t = toTag(v); return c => landlord(c) in ((peek(t(c)) || NOTHING).emb || NOTHING); },
      has_legitimacy: (v, op) => check(op, c => here(c).leg || 0, v),
      has_collaboration: v => { const t = toTag(get(v, 'target', '')), e = find(v, 'value') || { op: '>', v: '0' }; return check(e.op, c => (here(c).col || NOTHING)[t(c)] || 0, e.v); },
      has_victory_points: v => c => { const s = stateOf(c.s); return s ? (s.vp || 0) > 0 : null; },
      is_core_of: v => { const t = toTag(v); return c => (stateOf(c.s) || { cores: [] }).cores.includes(t(c)); },
      is_capital: v => yesNo(v, c => { const o = landlord(c); return country(o).cap === c.s; }),
      state: v => { const id = Number(v); return c => (statesKnown ? c.s === id : null); },
      is_coastal: v => yesNo(v, c => (ground && ground.at.has(c.s) ? coastal(c.s) : null)), is_on_continent: never, region: never,
      is_controlled_by_ROOT_or_ally: never,
      // Room for one more: shared places, or levels of a building that needs none. Locked places are those up to the limit of the game.
      free_building_slots: (v) => {
        const size = find(v, 'size') || { op: '>', v: '0' }, b = get(v, 'building', ''), all = get(v, 'include_locked') === 'yes', busy = get(v, 'include_constructions') === 'yes', at = get(v, 'province', '');
        return check(size.op, (c) => {
          const s = stateOf(c.s), y = yards.get(b);
          if (!s) return null;
          const waits = (shared) => (busy ? queued(c.s, b, shared, s.owner, at) : 0);
          if (y && y.prov) return Math.max(0, (y.max || 99) - (at ? inProvince(s, b, at) : Math.min(...provincesOf(s).map(p => inProvince(s, b, p)), 99)) - waits(false));
          const own = y && y.max ? y.max - (s.b[b] || 0) - waits(false) : 99;
          return y && !y.shared ? own : Math.max(0, Math.min(own, (all ? MOST_SLOTS : slotsOf(s)) - usedSlots(s) - waits(true)));
        }, size.v);
      },
      any_province_building_level: v => { const e = find(v, 'level') || { op: '>', v: '0' }, b = get(v, 'building', ''), n = number(e.v); return (c) => { const s = stateOf(c.s); return s ? placesOf(get(v, 'province', []), s, b, c).some(p => COMPARE[e.op](inProvince(s, b, p), valueOf(n, c))) : null; }; },
      can_construct_building: v => (c) => { const s = stateOf(c.s), t = typeof c.r === 'string' ? c.r : (s || NOTHING).owner; return s ? room(v, c.s, t) > 0 : null; },
      impassable: v => yesNo(v, c => { const s = stateOf(c.s); return s && !s.made ? Boolean(s.no) : null; }),
      has_damaged_buildings: v => yesNo(v, c => heldBy(landlord(c)).some(id => stateOf(id).dm)),
      has_resources_amount: v => { const e = find(v, 'amount') || { op: '>', v: '0' }, r = get(v, 'resource', ''), at = find(v, 'state') ? who(get(v, 'state')) : c => c.s; return check(e.op, c => { const s = stateOf(at(c)); return s && !s.made ? (get(v, 'delivered') === 'yes' ? depositOf(s, r).all : ((s.r || NOTHING)[r] || 0)) : null; }, e.v); },
      resource_count_trigger: v => conditions(v), num_owned_neighbour_states: (v, op) => check(op, c => (ground && typeof c.s === 'number' ? (nearTo.get(c.s) || NONE).filter(id => stateOf(id).owner === stateOf(c.s).owner).length : null), v),
      occupation_law: v => c => { const s = stateOf(c.s); return s && !s.made ? lawOf(s) === v : null; },
      building_count_trigger: v => conditions(v),
      has_opinion: v => { const t = toTag(get(v, 'target', '')), e = find(v, 'value') || { op: '>', v: '0' }; return (c) => { const o = here(c).op[t(c)]; return o === undefined ? null : COMPARE[e.op](o.n, Number(e.v)); }; },
      has_opinion_modifier: v => c => Object.values(here(c).op).some(o => o.by.includes(v)),
      has_wargoal_against: v => { const t = toTag(isList(v) ? get(v, 'target', '') : v), what = isList(v) ? get(v, 'type', '') : ''; return c => (here(c).v[`wargoal@${t(c)}`] && (!what || ((here(c).wg || NOTHING)[t(c)] || NONE).some(g => g.t === what)) ? true : sure(landlord(c)) ? false : null); },
      check_variable: v => variableTest(v), has_variable: v => { const at = place(isList(v) ? get(v, 'which', '') : v); return c => at.key in at.read(c); },
      has_decision: v => c => Object.keys(mindOf(actor(c)).dec).some(id => id.split('@')[0] === v), has_active_mission: v => c => Object.keys(mindOf(actor(c)).mis).some(id => id.split('@')[0] === v),
      has_cosmetic_tag: v => c => here(c).cos === v,
      has_dynamic_modifier: v => { const id = isList(v) ? get(v, 'modifier', '') : v, t = isList(v) && find(v, 'scope') ? toTag(get(v, 'scope')) : null; return (c) => { if (typeof c.s !== 'number') return id in here(c).dyn; const s = stateOf(c.s) || NOTHING; return id in (s.dyn || NOTHING) && (!t || (s.only || NOTHING)[id] === t(c)); }; },
      has_event_target: v => c => Boolean(c.o.tg && v in c.o.tg) || v in W.tgt, has_guaranteed: v => { const t = toTag(v); return c => known(c, x => Boolean(x.v[`guarantee@${t(c)}`])); },
      is_in_array: v => { const [name, value] = listAndValue(v), at = place(name || ''), n = value === undefined ? c => c.s : scoped(value); return c => items(at, c).includes(valueOf(n, c)); },
      any_of_scopes: v => scopesInList(v, true), all_of_scopes: v => scopesInList(v, false), any_of: v => scopesInList(v, true, true), all_of: v => scopesInList(v, false, true),
      meta_trigger: v => c => nested(() => conditions(meta(v, c))(c), null),
      has_non_aggression_pact_with: v => { const t = toTag(v); return c => known(c, (x, me) => pact(me, t(c))); },
      is_major: v => yesNo(v, c => { const f = here(c).v.major; return f === undefined ? (full || play.readyMade ? isGreat(landlord(c)) : null) : Boolean(f); }),
      num_faction_members: (v, op) => check(op, c => { const f = W.fac[here(c).fac]; return f ? f.in.length : known(c, () => 0); }, v),
      num_subjects: (v, op) => check(op, c => COUNTRY_LISTS.subject_country(c).length, v),
      has_autonomy_state: v => c => (here(c).lord ? here(c).aut === v : full || landlord(c) === tag || here(c).aut ? v === 'autonomy_free' : null),
      has_rule: v => { const id = isList(v) ? get(v, 'rule', '') : v; return c => minded(c, (x, t) => mayDo(t, id)); },
      has_relation_modifier: v => { const t = toTag(get(v, 'target', '')), m = get(v, 'modifier', ''); return c => Boolean((here(c).rel || {})[`${t(c)}|${m}`]); },
      has_annex_war_goal: v => TRIGGERS.has_wargoal_against(v), has_truce_with: v => { const t = toTag(v); return c => known(c, (x, me) => truce(me, t(c))); },
      is_guaranteed_by: v => { const t = toTag(v); return c => { const y = t(c); return Boolean((peek(y) || { v: {} }).v[`guarantee@${landlord(c)}`]) || (sure(y) ? false : null); }; },
      gives_military_access_to: v => { const t = toTag(v); return c => { const a = landlord(c), b = t(c); return here(c).v[`access@${b}`] || allied(a, b) ? true : sure(a) ? false : null; }; },
      can_declare_war_on: v => { const t = toTag(v); return c => known(c, (x, me) => { const y = t(c); return y !== me && !atWar(me, y) && !allied(me, y) && !pact(me, y) && !truce(me, y); }); },
      is_in_tech_sharing_group: v => c => (here(c).grp || NONE).includes(v), num_tech_sharing_groups: (v, op) => check(op, c => (here(c).grp || NONE).length, v),
      // How strong countries are against each other: on land, at sea, in factories.
      ...Object.fromEntries(Object.entries({ strength_ratio: t => powerOf(t), naval_strength_ratio: t => total(navyOf(t)), ic_ratio: (t) => { const { civ, mil, nav } = factoriesOf(t); return civ + mil + nav; } }).map(([k, size]) => [k, (v) => {
        const t = toTag(get(v, 'tag', '')), e = find(v, 'ratio') || { op: '>', v: '1' };
        return check(e.op, (c) => { const a = landlord(c), b = t(c); return b && warKnown && sure(a) && sure(b) ? size(a) / Math.max(0.1, size(b)) : null; }, e.v);
      }])),
      enemies_strength_ratio: (v, op) => check(op, c => known(c, (x, me) => (warKnown ? x.wars.reduce((n, w) => n + powerOf(w), 0) / Math.max(0.1, powerOf(me)) : null)), v),
      has_navy_size: v => { const e = find(v, 'size') || { op: '>', v: '0' }; const type = get(v, 'type', get(v, 'archetype', '')), k = type ? { capital_ship: 0, screen_ship: 1, submarine: 2 }[type] : -1; return k === undefined ? () => null : check(e.op, c => known(c, (x, me) => (warKnown ? Math.round(k < 0 ? total(shipsOf(me)) : shipsOf(me)[k]) : null)), e.v); },  // of single classes nothing is known
      has_deployed_air_force_size: v => { const e = find(v, 'size') || { op: '>', v: '0' }; const type = get(v, 'type', ''), k = type ? planeSort(type) - 1 : -1; return type && k < 0 ? () => null : check(e.op, c => known(c, (x, me) => (warKnown ? (type ? wingOf(me)[k] : total(wingOf(me))) : null)), e.v); },
      has_army_manpower: v => { const e = find(v, 'size') || { op: '>', v: '0' }; return check(e.op, c => known(c, (x, me) => (warKnown ? menOf(me) : null)), e.v); },
      casualties: (v, op) => check(op, c => known(c, x => x.dead), v), casualties_k: (v, op) => check(op, c => known(c, x => x.dead / 1000), v),
      has_fuel: (v, op) => check(op, c => (fuelKnown ? mine(c, () => tank(tag)[0] * 40) : null), v), fuel_ratio: (v, op) => check(op, c => (fuelKnown ? mine(c, () => { const fu = tank(tag); return fu[3] ? fu[0] / fu[3] : 0; }) : null), v),
      num_of_nukes: (v, op) => check(op, c => here(c).nuk || 0, v),
      has_tech_bonus: v => { const wants = [...all(v, 'technology'), ...all(v, 'category')].flatMap(e => words(e.v)); return c => minded(c, x => x.bon.some(b => wants.some(w => b.cats.includes(w) || b.techs.includes(w)))); },
      num_divisions_in_states: (v) => { const e = find(v, 'count') || { op: '>', v: '0' }, ids = words(get(v, 'states', [])).map(who), only = words(get(v, 'types', NONE)).filter(Boolean), not = words(get(v, 'exclude', NONE)).filter(Boolean); return check(e.op, c => (warKnown ? ids.reduce((n, id) => n + postedAt(id(c)).reduce((m, [t, a]) => m + (t === landlord(c) ? countOf(t, a.d, only, not) : 0), 0), 0) : null), e.v); },
      // Of a state. How far a colony of the first day goes along is known once a script has said so.
      state_population: (v, op) => check(op, c => { const s = stateOf(c.s); return s && !s.made ? headsIn(s) : null; }, v), state_population_k: (v, op) => check(op, c => { const s = stateOf(c.s); return s && !s.made ? headsIn(s) / 1000 : null; }, v),
      has_state_category: v => (c) => { const s = stateOf(c.s); return s && s.cat ? s.cat === v : null; },
      non_damaged_building_level: v => { const e = find(v, 'level') || { op: '>', v: '0' }, b = get(v, 'building', ''); return check(e.op, c => { const s = stateOf(c.s); if (!s) return null; const y = yards.get(b); return y && y.prov ? s.b[b] || 0 : sound(s, b); }, e.v); },
      compliance: (v, op) => check(op, c => temper(c.s, 'cmp'), v), resistance: (v, op) => check(op, c => temper(c.s, 'rst'), v), has_resistance: v => yesNo(v, c => { const n = temper(c.s, 'rst'); return n === null ? null : n > 0; }), has_active_resistance: v => TRIGGERS.has_resistance(v),
      is_demilitarized_zone: v => yesNo(v, c => Boolean((stateOf(c.s) || {}).dmz)), is_occupied: v => yesNo(v, c => { const s = stateOf(c.s); return s && !s.made ? holder(c.s) !== s.owner : null; }), is_occupied_state: v => TRIGGERS.is_occupied(v),
      occupied_country_tag: v => { const t = toTag(v); return c => { const s = stateOf(c.s); return s && !s.made ? s.owner === t(c) && holder(c.s) !== s.owner : null; }; },
      is_island_state: v => yesNo(v, c => (ground && ground.at.has(c.s) ? !(nearTo.get(c.s) || NONE).length : null)), is_one_state_island: v => TRIGGERS.is_island_state(v),
      is_controlled_by_or_ally: v => { const t = toTag(v); return c => { const s = stateOf(c.s), h = s && !s.made ? holder(c.s) : null; return h === null ? null : h === t(c) || allied(h, t(c)); }; },
      if: (v) => {
        const arms = armsOf(v).map(a => [conditions(a.limit), conditions(a.body)]);
        return (c) => { for (const [when, then] of arms) { const x = when(c); if (x === null) return null; if (x) return then(c); } return true; };
      },
      set_temp_variable: v => { const f = effect({ k: 'set_temp_variable', op: '=', v }); return (c) => { f(c); return true; }; },
      log: () => yes,
    };
    for (const g of ideologies) TRIGGERS[g] = (v, op) => check(op, (c) => { const x = here(c); return Object.keys(x.pop).length ? (x.pop[g] || 0) / 100 : null; }, v);

    /* ----- more conditions: what the game documents and the table above leaves out */
    // `{ target = GER value > 5 }`: the comparison that stands under `key`.
    const sized = (v, key, read, usual = '0') => { const e = find(v, key) || { op: '>', v: usual }; return check(e.op, read, e.v); };
    const tagUnder = (v, ...keys) => toTag(isList(v) ? keys.map(k => get(v, k)).find(x => x !== undefined) || '' : v);
    // Collections compare with the bound included, whatever sign is written.
    const INCLUSIVE = { '>': '>=', '<': '<=' };
    const bounds = (list, read) => { const tests = list.map(e => check(INCLUSIVE[e.op] || e.op, read, e.v)); return (c) => { let r = true; for (const t of tests) { const x = t(c); if (x === false) return false; if (x === null) r = null; } return r; }; };
    const factoriesIn = (ids) => ids.reduce((n, id) => { const { b } = stateOf(id); return n + (b.industrial_complex || 0) + (b.arms_factory || 0) + (b.dockyard || 0); }, 0);
    // What a country takes from another one: the states of its people that it holds.
    const takenFrom = (h, t) => heldBy(h).filter(id => { const s = stateOf(id); return h !== t && (s.owner === t || s.cores.includes(t)) && !s.cores.includes(h); });
    const average = (ids, key) => (ids.length ? ids.reduce((n, id) => n + (temper(id, key) || 0), 0) / ids.length : 0);
    const monthsOf = (t, x) => (W.day - begun(t, x)) / 30;
    const warShare = (c, t) => { const all = [t, ...Object.keys(W.c).filter(x => x !== t && friends(x, t) && W.c[x].wars.some(w => c.wars.includes(w)))].reduce((n, x) => n + country(x).sc, 0); return all ? c.sc / all : 0; };
    const shipsLike = (t, kind) => { const c = country(t); let n = 0; for (const id in c.stock) { const g = gearOf(id); if (g && g.kind === 'nav' && (isA(id, kind) || shipKind(g.base || id) === kind)) n += c.stock[id]; } return n; };
    const shipKind = (id) => ['', 'capital', 'screen', 'submarine', 'convoy'][shipSort(id)];
    const planesLike = (t, kind) => { const c = country(t); let n = 0; for (const id in c.stock) { const g = gearOf(id); if (g && isPlane(g.base || id) && isA(id, kind)) n += c.stock[id]; } return n; };
    // What the divisions of the played country carry, or should carry.
    const gearInUse = (kind) => { const c = country(tag); let n = 0; for (const k in c.div) { const { gear: need } = needOf(k); for (const g in need) if (isKind(g, kind) || g === kind) n += need[g] * c.div[k]; } return n; };
    const unitsIn = (t, k) => (country(t).tpl[k] || (t === tag ? null : country(tag).tpl[k]) || NOTHING);
    const holdsUnit = (t, k, kinds2) => { const x = unitsIn(t, k), all = [...Object.keys(x.r || NOTHING), ...Object.keys(x.s || NOTHING)]; return all.some(id => kinds2.some(u => unitWords(id).has(u))); };
    const FREEDOM = ['autonomy_integrated_puppet', 'autonomy_puppet', 'autonomy_colony', 'autonomy_dominion', 'autonomy_free'];
    // How free a kind of dependency is, from 0 to 1: as its file says, else by the usual order of their names.
    const freedomOf = once((id) => {
      if (!id || id === 'free') return 1;
      const key = (play.autonomy || NOTHING)[id] !== undefined || id.startsWith('autonomy_') ? id : `autonomy_${id}`, body = (play.autonomy || NOTHING)[key], i = FREEDOM.indexOf(key);
      return body !== undefined && find(parse(body), 'min_freedom_level') ? Number(get(parse(body), 'min_freedom_level')) || 0 : i < 0 ? 0.5 : i / (FREEDOM.length - 1);
    });
    const freeNow = (c) => c.free ?? freedomOf(c.aut);
    const levelsOfFreedom = () => { const own = Object.keys(play.autonomy || NOTHING); return (own.length ? own : FREEDOM).map(id => [id, freedomOf(id)]).sort((a, b) => a[1] - b[1]); };
    const nextFreedom = (c) => levelsOfFreedom().find(([, n]) => n > freedomOf(c.aut) + 1e-9) || ['autonomy_free', 1];
    // Simple numbers of a country or a state, for conditions and as variables alike.
    const MEASURES = {
      political_power_growth: c => minded(c, (x, t) => politicalPower(t).daily), command_power_daily: c => minded(c, (x, t) => commandGain(t)),
      num_of_available_military_factories: c => (statesKnown ? mine(c, () => Math.max(0, factoriesOf(tag).mil - busyLines('mil'))) : null), num_of_available_naval_factories: c => (statesKnown ? mine(c, () => Math.max(0, factoriesOf(tag).nav - busyLines('nav'))) : null),
      num_of_owned_factories: c => (statesKnown ? factoriesIn(ownedBy(landlord(c))) : null), num_of_controlled_factories: c => (statesKnown ? factoriesIn(heldBy(landlord(c))) : null),
      manpower_per_military_factory: c => known(c, (x, t) => menOf(t) / Math.max(1, factoriesOf(t).mil)), longest_war_length: c => known(c, (x, t) => x.wars.reduce((n, w) => Math.max(n, monthsOf(t, w)), 0)),
      original_research_slots: c => minded(c, (x, t) => (t === tag ? W.slot0 ?? x.slots : 2)), has_added_tension_amount: c => known(c, x => x.ten || 0), convoy_threat: c => (warKnown ? known(c, x => clamp(x.sunk || 0, 0, 1)) : null),
      any_war_score: c => (warKnown ? known(c, x => (x.wars.length ? x.sc : 0)) : null), any_war_participation: c => (warKnown ? known(c, (x, t) => (x.wars.length ? warShare(x, t) : 0)) : null),
      enemies_naval_strength_ratio: c => (warKnown ? known(c, (x, t) => x.wars.reduce((n, w) => n + total(navyOf(w)), 0) / Math.max(0.1, total(navyOf(t)))) : null),
      alliance_naval_strength_ratio: c => (warKnown ? known(c, (x, t) => [t, ...COUNTRY_LISTS.allied_country(c)].reduce((n, w) => n + total(navyOf(w)), 0) / Math.max(0.1, x.wars.reduce((n, w) => n + total(navyOf(w)), 0))) : null),
      num_of_supply_nodes: c => (statesKnown ? known(c, (x, t) => builtBy(t, 'supply_node')) : null), land_doctrine_level: c => minded(c, x => Object.keys(x.tech).filter(id => (docs.get(id) || NOTHING).doc === 'army').length),
      current_conscription_amount: c => (statesKnown ? known(c, (x, t) => menOf(t)) : null), target_conscription_amount: c => (statesKnown ? known(c, (x, t) => menOf(t)) : null), conscription_ratio: c => (statesKnown ? known(c, () => 1) : null), foreign_manpower: c => known(c, () => 0),
      compare_autonomy_progress_ratio: c => { const x = here(c); return x.lord ? clamp((freeNow(x) - freedomOf(x.aut)) / Math.max(0.01, nextFreedom(x)[1] - freedomOf(x.aut)), 0, 1) : known(c, () => 0); },
      amount_manpower_in_training: c => minded(c, x => x.trn.reduce((n, k) => n + needOf(k.t, x).mp * k.n, 0)), amount_manpower_in_deployment_queue: c => minded(c, () => 0),
      resistance_target: c => (stateOf(c.s) && !stateOf(c.s).made ? moodOf(c.s).goal : null), resistance_speed: c => (stateOf(c.s) && !stateOf(c.s).made ? moodOf(c.s).rise / 28 : null), compliance_speed: c => (stateOf(c.s) && !stateOf(c.s).made ? moodOf(c.s).gain / 28 : null),
      num_faction_goals: c => { const f = W.fac[here(c).fac]; return f ? Object.keys(f.g || NOTHING).length : 0; },
    };
    for (const k in MEASURES) if (!TRIGGERS[k]) TRIGGERS[k] = (v, op) => check(op, MEASURES[k], v);
    Object.assign(TRIGGERS, {
      and: v => TRIGGERS.AND(v), or: v => TRIGGERS.OR(v), not: v => TRIGGERS.NOT(v),
      has_game_rule: v => { const id = get(v, 'rule', ''), want = get(v, 'option', ''); return () => { const now = (W.gr || NOTHING)[id] ?? (play.gameRules || NOTHING)[id]; return now === undefined ? null : now === want; }; },
      scope_exists: v => yesNo(v, c => c.s !== undefined && c.s !== null), check_expr: v => { const f = number(v); return (c) => { const n = valueOf(f, c); return n === null ? null : n !== 0; }; },
      owns_any_state_of: v => { const list = words(v).map(who); return c => (statesKnown ? list.some(id => (stateOf(id(c)) || NOTHING).owner === landlord(c)) : null); },
      any_claim: v => yesNo(v, c => { const t = landlord(c); return [...baseStates.keys()].some(id => { const s = stateOf(id); return (s.clm || NONE).includes(t) || (s.owner === t && (s.clm || NONE).length > 0); }); }),
      is_on_continent: v => c => { const at = typeof c.s === 'number' ? lies('continent', c.s) : lies('continent', seatOf(landlord(c))); return at === null ? null : at === v; }, region: v => c => { const at = lies('region', c.s); return at === null ? null : String(at) === v; },
      is_on_same_continent_as: v => { const to = who(v), seat = s => (typeof s === 'number' ? s : seatOf(s)); return (c) => { const s = to(c), at = s === undefined ? null : lies('continent', seat(s)); return at === null ? null : at === lies('continent', seat(typeof c.s === 'number' ? c.s : landlord(c))); }; },
      is_in_home_area: v => yesNo(v, c => (ground && stateOf(c.s) ? homeArea(stateOf(c.s).owner).has(c.s) : null)), is_owner_neighbor_of: v => { const t = toTag(v); return c => (ground ? GAME_ARRAYS.neighbors_owned(c).includes(t(c)) : null); },
      is_ally_with: v => { const t = toTag(v); return c => known(c, (x, me) => me === t(c) || allied(me, t(c))); }, has_military_access_to: v => { const t = toTag(v); return c => { const a = t(c), b = landlord(c); return (peek(a) || { v: NOTHING }).v[`access@${b}`] || allied(a, b) ? true : sure(a) ? false : null; }; },
      has_market_access_with: v => { const t = toTag(v); return c => { const a = landlord(c), b = t(c); return country(a).v[`market@${b}`] || (peek(b) || { v: NOTHING }).v[`market@${a}`] ? true : allied(a, b) || a === b ? true : null; }; },
      has_war_with_major: v => yesNo(v, c => known(c, x => x.wars.some(isGreat))), civilwar_target: v => { const t = toTag(v); return c => rivalOf(landlord(c)) === t(c) && Boolean(t(c)); },
      has_war_with_wargoal_against: v => { const t = tagUnder(v, 'target'), type = isList(v) ? get(v, 'type') : undefined; return c => { const x = here(c), y = t(c), g = (x.wg || NOTHING)[y]; return atWar(landlord(c), y) ? Boolean(x.agg[y]) && (!type || !g || g.some(k => k.t === type)) : sure(landlord(c)) ? false : null; }; },
      has_offensive_war_without_friend: v => { const t = toTag(v); return c => { const x = here(c), y = peek(t(c)); return !x.wars.length ? (sure(landlord(c)) ? false : null) : x.wars.some(w => x.agg[w] && !(y && y.wars.includes(w))); }; },
      war_length_with: v => { const t = tagUnder(v, 'tag'); return sized(v, 'months', c => (atWar(landlord(c), t(c)) ? monthsOf(landlord(c), t(c)) : 0)); },
      compare_autonomy_state: (v, op) => c => { const x = here(c), f = COMPARE[op] || COMPARE['>']; return x.lord || sure(landlord(c)) ? f(x.lord ? freedomOf(x.aut) : 1, isList(v) ? 0 : freedomOf(v)) : null; },
      compare_ideology_with_faction: v => { const t = toTag(get(v, 'leader', 'FROM')); return sized(v, 'value', c => { const lead = peek(t(c)); return lead && Object.keys(here(c).pop).length ? (here(c).pop[lead.gov] || 0) / 100 : null; }); },
      ideology_support_trigger: v => conditions(v), has_country_leader_ideology: v => c => { const l = leaderOf(landlord(c)); return l ? l.ideology === v : null; },
      naval_strength_comparison: v => { const t = toTag(get(v, 'other', 'FROM')); return sized(v, 'ratio', c => (warKnown && sure(landlord(c)) && sure(t(c)) ? total(navyOf(landlord(c))) / Math.max(0.1, total(navyOf(t(c)))) : null), '1'); },
      stockpile_ratio: v => { const kind = get(v, 'archetype', ''); return sized(v, 'ratio', c => mine(c, x => inStock(x, kind) / Math.max(1, gearInUse(kind)))); },
      controls_province: v => { const p = Number(v); return c => { const id = stateWith(p); return id ? holder(id) === landlord(c) : null; }; }, has_province_controller: v => TRIGGERS.controls_province(v),
      has_template: v => c => minded(c, x => x.tpl[v] !== undefined), has_template_containing_unit: v => c => minded(c, (x, t) => Object.keys(x.tpl).some(k => holdsUnit(t, k, words(v)))),
      power_balance_daily_change: v => sized(v, 'value', c => minded(c, (x, t) => { const m = modifiersOf(t); return x.bop[get(v, 'id', '')] ? (m.power_balance_daily || 0) + (m.power_balance_weekly || 0) / 7 : 0; })),
      power_balance_weekly_change: v => sized(v, 'value', c => minded(c, (x, t) => { const m = modifiersOf(t); return x.bop[get(v, 'id', '')] ? (m.power_balance_daily || 0) * 7 + (m.power_balance_weekly || 0) : 0; })),
      has_any_power_balance: v => yesNo(v, c => minded(c, x => Object.keys(x.bop).length > 0)),
      has_contested_owner: v => { const to = who(v); return c => { const x = to(c), [id, t] = typeof c.s === 'number' ? [c.s, x] : [x, landlord(c)]; return ((stateOf(id) || NOTHING).cto || NONE).includes(t); }; },
      core_compliance: v => { const t = tagUnder(v, 'occupied_country_tag'); return sized(v, 'value', c => average(takenFrom(landlord(c), t(c)), 'cmp')); }, core_resistance: v => { const t = tagUnder(v, 'occupied_country_tag'); return sized(v, 'value', c => average(takenFrom(landlord(c), t(c)), 'rst')); },
      distance_to: v => { const to = who(get(v, 'target', get(v, 'state', ''))); return sized(v, 'value', (c) => { const s = to(c), a = typeof s === 'string' ? seatOf(s) : s, b = typeof c.s === 'number' ? c.s : seatOf(landlord(c)); return ground && a && b ? apart(a, b) / step * 100 : null; }); },
      has_resources_rights: v => {
        const at = isList(v) && find(v, 'state') ? who(get(v, 'state')) : null, to = isList(v) && find(v, 'receiver') ? toTag(get(v, 'receiver')) : null, only = isList(v) ? words(get(v, 'resources', NONE)).filter(Boolean) : NONE;
        return (c) => { const s = stateOf(at ? at(c) : c.s), t = to ? to(c) : typeof c.s === 'string' ? landlord(c) : landlord(c.p || c), have = s ? Object.keys(s.r || NOTHING).filter(r => s.r[r] > 0) : NONE; return have.length > 0 && (only.length ? only : have).every(r => { const g = (s.rg || NOTHING)[r] || (s.rg || NOTHING)['*']; return (g || holder(s.id)) === t; }); };
      },
      is_exiled_in: v => { const t = toTag(v); return c => Boolean(here(c).host) && here(c).host === t(c); }, is_hosting_exile: v => { const t = toTag(v); return c => Boolean(peek(t(c))) && peek(t(c)).host === landlord(c); }, is_exile_host: v => yesNo(v, c => GAME_ARRAYS.exiles(c).length > 0),
      is_in_peace_conference: v => yesNo(v, c => Boolean(W.deal) && (W.deal.l.includes(landlord(c)) || W.deal.w.some(([t]) => t === landlord(c)))), pc_is_winner: v => yesNo(v, c => Boolean(W.deal) && W.deal.w.some(([t]) => t === landlord(c))), pc_is_loser: v => yesNo(v, c => Boolean(W.deal) && W.deal.l.includes(landlord(c))),
      has_border_war: v => yesNo(v, c => (W.bw || NONE).some(b => (typeof c.s === 'number' ? b.a.s === c.s || b.d.s === c.s : [b.a.t, b.d.t].includes(landlord(c))))), is_border_war: v => TRIGGERS.has_border_war(v),
      has_border_war_with: v => { const to = who(v); return c => { const x = to(c), fits = (b, s) => (typeof s === 'number' ? b.s === s : b.t === s), me = typeof c.s === 'number' ? c.s : landlord(c); return (W.bw || NONE).some(b => (fits(b.a, me) && fits(b.d, x)) || (fits(b.d, me) && fits(b.a, x))); }; },
      has_border_war_between: v => { const [a, b] = ['attacker', 'defender'].map(k => who(get(v, k, get(v, 'state', '')))); return c => (W.bw || NONE).some(w => (w.a.s === a(c) && w.d.s === b(c)) || (w.a.s === b(c) && w.d.s === a(c))); },
      has_available_idea_with_traits: v => ideasWithTraits(v, (i, c) => ['open', 'unsure', 'poor'].includes(jobState(i, c))), has_allowed_idea_with_traits: v => ideasWithTraits(v, () => true),
      army_manpower_in_state: v => { const at = who(get(v, 'state', 'THIS')); return sized(v, 'amount', c => { const id = at(c), t = landlord(c), type = get(v, 'type', ''); return warKnown && typeof id === 'number' ? postedAt(id).reduce((n, [x, a]) => n + (x === t ? Object.keys(a.d).reduce((m, k) => m + (!type || isOfType(t, k, type) ? mightOf(t, k).mp * a.d[k] : 0), 0) : 0), 0) : null; }); },
      num_battalions_in_states: v => { const ids = words(get(v, 'states', NONE)).map(who), only = words(get(v, 'types', NONE)).filter(Boolean), not = words(get(v, 'exclude', NONE)).filter(Boolean); return sized(v, 'count', c => (warKnown ? ids.reduce((n, id) => n + postedAt(id(c)).reduce((m, [t, a]) => m + (t === landlord(c) ? Object.keys(a.d).reduce((s, k) => { const r = unitsIn(t, k).r || NOTHING; return s + a.d[k] * Object.keys(r).reduce((q, u) => q + ((only.length && !only.includes(u)) || not.includes(u) ? 0 : r[u]), 0); }, 0) : 0), 0), 0) : null)); },
      collection_size: v => { const list = collection(v); return bounds(all(v, 'value'), c => { const x = list(c); return x ? x.length : null; }); },
      collection_contains: v => { const list = collection(get(v, 'collection', '')), want = [...words(get(v, 'countries', NONE)), ...words(get(v, 'country', NONE))].map(scoped); return c => { const x = list(c); return x ? want.every(t => x.includes(valueOf(t, c))) : null; }; },
      any_collection_element: v => { const list = collection(get(v, 'collection', get(v, 'input', 'game:scope'))), test = conditions(without(v, 'collection', 'input', 'count', 'tooltip')), need = number(get(v, 'count', '1')); return (c) => { const x = list(c); if (!x) return null; let n = 0, maybe = 0; for (const s of x) { const r = test(into(c, s)); if (r) n++; else if (r === null) maybe++; } const least = valueOf(need, c); return n >= least ? true : n + maybe >= least ? null : false; }; },
      all_collection_elements: v => { const list = collection(get(v, 'collection', get(v, 'input', 'game:scope'))), test = conditions(without(v, 'collection', 'input', 'tooltip')); return (c) => { const x = list(c); if (!x) return null; let r = true; for (const s of x) { const y = test(into(c, s)); if (y === false) return false; if (y === null) r = null; } return r; }; },
      count_in_collection: v => {
        const list = collection(get(v, 'collection', get(v, 'input', 'game:scope'))), house = words(get(v, 'buildings', NONE)).filter(Boolean), men = get(v, 'manpower') === 'yes', other = find(v, 'unit') || find(v, 'unit_category') || find(v, 'equipment_ratio'), stock = get(v, 'stockpile');
        return sized(v, 'size', (c) => { const x = list(c); if (!x || other) return null; const each2 = s => (house.length ? (typeof s === 'number' ? house.reduce((n, b) => n + storeys(stateOf(s), b), 0) : house.reduce((n, b) => n + builtBy(s, b), 0)) : men ? (typeof s === 'string' ? menOf(s) : 0) : stock ? (typeof s === 'string' ? inStock(country(s), stock) : 0) : 1); return x.reduce((n, s) => n + each2(s), 0); });
      },
      has_resources_in_collection: v => { const list = collection(get(v, 'collection', 'game:scope')), r = get(v, 'resource', ''); return sized(v, 'amount', (c) => { const x = list(c); return x && statesKnown ? x.reduce((n, s) => n + (typeof s === 'string' ? (get(v, 'extracted') === 'yes' || get(v, 'buildings') === 'yes' ? dugBy(s, r) : resourcesOf(s)[r] || 0) : depositOf(stateOf(s), r).all), 0) : null; }); },
    });
    const dugBy = (t, r) => heldBy(t).reduce((n, id) => n + depositOf(stateOf(id), r).all, 0);
    const ideasWithTraits = (v, fits) => {
      const traits = words(get(v, 'idea', get(v, 'traits', NONE))), skip = words(get(v, 'ignore', NONE)), people2 = get(v, 'characters') === 'yes', least = number(get(v, 'limit', '0'));
      return c => minded(c, (x, t) => { const me = self(t); let n = 0; for (const cat of seats.keys()) for (const i of candidates(cat, t)) if ((!people2 || i.role) && !skip.includes(i.id) && !(i.id in x.ideas) && i.traits.some(k => traits.includes(k)) && fits(i, me)) n++; return n > valueOf(least, c); });
    };
    // Commands that may stand among conditions: they count something out for the condition behind them.
    for (const k of ['add_to_temp_array', 'add_to_temp_variable', 'clamp_temp_variable', 'clear_temp_array', 'divide_temp_variable', 'find_highest_in_array', 'find_lowest_in_array', 'get_highest_scored_country_temp', 'get_sorted_scored_countries_temp', 'get_supply_vehicles_temp',
      'modulo_temp_variable', 'multiply_temp_variable', 'print_variables', 'remove_from_temp_array', 'resize_temp_array', 'round_temp_variable', 'subtract_from_temp_variable']) TRIGGERS[k] = (v) => { const f = effect({ k, op: '=', v }); return (c) => { f(c); return true; }; };
    // A condition is also asked by whoever only looks. So its dice fall the same way all day long.
    TRIGGERS.set_temp_variable_to_random = (v) => { const roll = effect({ k: 'set_temp_variable_to_random', op: '=', v }), by = hashOf(JSON.stringify(v)); return (c) => { const { seed } = W; W.seed = (Math.imul(W.day + by, 0x9E3779B1) ^ hashOf(String(c.s))) | 0; try { roll(c); } finally { W.seed = seed; } return true; }; };
    /* What the game counts by itself, for scripts to read: `num_core_states`, `opinion@GER`. Numbers with an unknown answer are null. */
    const leading = (c, but) => { const x = here(c); let best = ''; for (const g in x.pop) if (!(but === 'exclude_ruling_party' && g === x.gov) && (!best || x.pop[g] > x.pop[best])) best = g; return best; };
    const inThousands = (read) => (c, k) => { const n = read(c, k); return n === null || n === undefined ? null : n / 1000; };
    const recruits = (c) => (statesKnown ? known(c, (x, t) => manpower(t)) : null), inArmy = (c) => (warKnown ? known(c, (x, t) => { let n = 0; for (const id in x.arm) for (const k in x.arm[id].d) n += mightOf(t, k).mp * x.arm[id].d[k]; return n; }) : null);
    const shipCount = (c) => (warKnown ? known(c, (x, t) => (t === tag ? Object.keys(x.stock).reduce((n, id) => n + ((gearOf(id) || NOTHING).kind === 'nav' ? x.stock[id] : 0), 0) : Math.round(total(shipsOf(t))))) : null);
    const inCores = (kind) => (c, k) => { const t = toTag(k)(c), me = landlord(c); return statesKnown ? heldBy(t).filter(id => stateOf(id).cores.includes(me)).reduce((n, id) => n + (stateOf(id).b[kind] || 0), 0) : null; };
    Object.assign(READ, MEASURES, {
      autonomy_ratio: c => { const x = here(c); return x.lord ? freeNow(x) : -1; }, current_party_ideology_group: c => here(c).gov, highest_party_ideology: c => leading(c), highest_party_popularity: c => (here(c).pop[leading(c)] || 0) / 100,
      days_until_next_election: c => minded(c, x => (x.elections && x.every ? Math.max(0, (x.voted || W.start) + x.every * 30 - W.day) : -1)), legitimacy: c => { const x = here(c); return x.host ? x.leg || 0 : -1; },
      manpower_k: inThousands(READ.manpower), max_available_manpower: READ.manpower, max_available_manpower_k: inThousands(READ.manpower), max_manpower: recruits, max_manpower_k: inThousands(recruits), deployed_army_manpower_k: inThousands(inArmy), deployed_total_manpower_k: inThousands(inArmy),
      num_armies: c => armySize(c), num_divisions: c => armySize(c), num_core_states: c => (statesKnown ? STATE_LISTS.core_state(c).length : null), num_owned_states: c => (statesKnown ? ownedBy(landlord(c)).length : null), num_ships: shipCount,
      num_deployed_planes: c => (warKnown ? known(c, (x, t) => Math.round(total(wingOf(t)))) : null), faction_leader: c => (W.fac[here(c).fac] || NOTHING).lead || 0, overlord: c => here(c).lord || 0, original_tag: c => homeTag(landlord(c)), capital: c => seatOf(landlord(c)) || 0,
      country_leader: c => { const l = leaderOf(landlord(c)); return l && l.id ? thing('man', landlord(c), l.id) : 0; }, host: c => here(c).host || 0, fuel_k: c => (fuelKnown ? mine(c, () => tank(tag)[0] * 0.04) : null), max_fuel_k: c => (fuelKnown ? mine(c, () => tank(tag)[3] * 0.04) : null),
      army_experience: c => minded(c, x => x.xp[0]), navy_experience: c => minded(c, x => x.xp[1]), air_experience: c => minded(c, x => x.xp[2]), casualties: c => known(c, x => x.dead || 0), casualties_k: c => known(c, x => (x.dead || 0) / 1000),
      num_subjects: c => COUNTRY_LISTS.subject_country(c).length, num_faction_members: c => COUNTRY_LISTS.faction_member(c).length, num_researched_technologies: c => Object.keys(here(c).tech).length, amount_research_slots: c => minded(c, x => x.slots),
      num_occupied_states: c => (statesKnown ? STATE_LISTS.occupied_state(c).length : null), num_nukes: c => here(c).nuk || 0, num_of_nukes: c => here(c).nuk || 0, political_power_daily: c => minded(c, (x, t) => politicalPower(t).daily),
      industrial_complex_level: c => READ_AT.building_level(c, 'industrial_complex'), arms_factory_level: c => READ_AT.building_level(c, 'arms_factory'), infrastructure_level: c => READ_AT.building_level(c, 'infrastructure'),
      compliance: c => (typeof c.s === 'number' ? temper(c.s, 'cmp') : null), resistance: c => (typeof c.s === 'number' ? temper(c.s, 'rst') : null), state_population: c => (stateOf(c.s) ? headsIn(stateOf(c.s)) : null), state_population_k: c => (stateOf(c.s) ? headsIn(stateOf(c.s)) / 1000 : null),
      owner: c => landlord(c) || 0, controller: c => (typeof c.s === 'number' ? holder(c.s) || 0 : landlord(c)), id: c => c.s,
    });
    Object.assign(READ_AT, {
      highest_party_ideology: leading, highest_party_popularity: (c, k) => (here(c).pop[leading(c, k)] || 0) / 100, party_popularity_100: (c, k) => here(c).pop[k === 'ruling_party' ? here(c).gov : groupOf(k)] || 0,
      party_popularity: (c, k) => (here(c).pop[k === 'ruling_party' ? here(c).gov : groupOf(k)] || 0) / 100, opinion: (c, k) => { const o = here(c).op[toTag(k)(c)]; return o ? o.n : 0; },
      num_equipment: (c, k) => (kinds.has(k) ? mine(c, x => inStock(x, k)) : null), num_equipment_in_armies: (c, k) => mine(c, () => gearInUse(k)), num_equipment_in_armies_k: (c, k) => mine(c, () => gearInUse(k) / 1000),
      num_target_equipment_in_armies: (c, k) => mine(c, () => gearInUse(k)), num_target_equipment_in_armies_k: (c, k) => mine(c, () => gearInUse(k) / 1000),
      num_armies_in_state: (c, k) => (warKnown ? postedAt(Number(valueOf(number(k), c))).reduce((n, [t, a]) => n + (t === landlord(c) ? sizeOf(a) : 0), 0) : null),
      num_ships_with_type: (c, k) => (warKnown ? mine(c, (x, t) => shipsLike(t, k)) : null), num_deployed_planes_with_type: (c, k) => (warKnown ? mine(c, (x, t) => planesLike(t, k)) : null),
      days_decision_timeout: (c, k) => { const until = mindOf(actor(c)).dec[k]; return until === undefined ? 0 : Math.max(0, until - W.day); }, days_mission_timeout: (c, k) => { const until = mindOf(actor(c)).mis[k]; return until === undefined ? 0 : Math.max(0, until - W.day); },
      num_of_civilian_factories_in_cores: inCores('industrial_complex'), num_of_military_factories_in_cores: inCores('arms_factory'), num_of_naval_factories_in_cores: inCores('dockyard'),
      resource_imported: (c, k) => mine(c, x => (x.imp[k] || 0) * perTrade()), faction_resource_extracted: (c, k) => (statesKnown ? GATHER.faction_members(c).reduce((n, t) => n + dugBy(t, k), 0) : null),
      global_resource_extracted: (c, k) => (statesKnown ? everyCountry().reduce((n, t) => n + dugBy(t, k), 0) : null),
    });
    const READ_WORLD = { num_days: () => W.day, date: () => W.day, year: () => dateOf(W.day)[0], threat: () => W.threat / 100, difficulty: () => 1 };

    // The branches of an `if`: its own, then every else_if and else.
    const armsOf = (v, limit = get(v, 'limit', [])) => [{ limit, body: without(v, 'limit', 'else', 'else_if') },
      ...v.filter(e => isList(e.v) && (e.k === 'else_if' || e.k === 'else')).flatMap(e => armsOf(e.v, e.k === 'else' ? [] : undefined))];

    // Scripted effects and triggers may call each other, also in circles.
    function nested(run, or) {
      if (!depth) steps = 0;
      if (depth > 40 || ++steps > 20000) return or;
      depth++;
      try { return run(); } finally { depth--; }
    }

    // The word as this file writes it: the game reads Has_War and has_war alike. Names of the mod and of countries stay as they are.
    function spelt(k, table, own) {
      if (table[k] || own[k] !== undefined || isTag(k)) return k;
      const small = k.toLowerCase();
      return small !== k && (table[small] || SILENT.has(small) || NOTED.has(small) || own[small] !== undefined) ? small : k;
    }

    const conditionCache = new Map();
    function condition(e) {
      const read = conditionCache.get(e);
      if (read) return read;
      let f = null, asks = false;
      const { v, op } = e, k = spelt(e.k, TRIGGERS, play.triggers);
      if (TRIGGERS[k]) { try { f = TRIGGERS[k](v, op, e); } catch (_) { f = damaged(e); } asks = !['AND', 'OR', 'NOT', 'and', 'or', 'not', 'if', 'count_triggers', 'hidden_trigger', 'custom_trigger_tooltip'].includes(k); }
      else if (BUILDING_KEYS.has(k) && !isList(v)) f = check(op, c => { if (typeof c.s === 'string') return known(c, (x, t) => builtBy(t, k)); const s = stateOf(c.s); return s && !s.made ? storeys(s, k) : null; }, v);
      else if (resourceNames.includes(k) && !isList(v)) f = check(op, c => { if (typeof c.s === 'string') return known(c, (x, t) => resourcesOf(t)[k] || 0); const s = stateOf(c.s); return s && !s.made ? depositOf(s, k).all : null; }, v);
      else {
        const list = isList(v) && listKey(k, ['any_', 'all_'], v);
        const to = isList(v) && scopeKey(k);
        if (list) {
          const inner = conditions(list[2].length ? without(v, ...list[2]) : v), any = list[0] === 'any_';
          f = (c) => {
            const items = list[1](c);
            if (!items) return null;
            let r = !any;
            for (const s of items) { const x = inner(into(c, s)); if (x === any) return any; if (x === null) r = null; }
            return r;
          };
        } else if (to) {
          const inner = conditions(v);
          f = (c) => { const s = to(c); return s === undefined || s === null || (typeof s === 'number' && !stateOf(s)) ? null : inner(into(c, s)); };
        } else if (play.triggers[k] !== undefined) {
          let body = null;
          const want = v !== 'no';
          f = (c) => {
            if (!body) body = compiled(`script:${k}`, () => conditions(parse(play.triggers[k])));
            const r = nested(() => body(c), null);
            return r === null ? null : r === want;
          };
        }
      }
      if (!f) { doubt('trigger', e); f = () => { if (!looking) met.add(`trigger ${k}`); return null; }; asks = true; }
      const base = f, name = source(e);
      const names = new Map();  // one name for each country and state: to make it again for every question took long
      if (asks) f = (c) => {
        const r = base(c);
        if (r !== null) return r;
        let id = names.get(c.s);
        if (id === undefined) names.set(c.s, id = `${c.s}|${name}`);
        if (id in W.as) return W.as[id];
        if (!looking && !unknown.has(id)) unknown.set(id, { id, scope: c.s, entry: e });
        return null;
      };
      conditionCache.set(e, f);
      return f;
    }
    const conditionsCache = new Map();
    function conditions(ast) {
      if (!isList(ast) || !ast.length) return yes;
      let f = conditionsCache.get(ast);
      if (f) return f;
      const tests = ast.filter(e => e.k && e.k !== 'tooltip').map(condition);
      f = tests.length === 1 ? tests[0] : (c) => { let r = true; for (const t of tests) { const x = t(c); if (x === false) return false; if (x === null) r = null; } return r; };
      conditionsCache.set(ast, f);
      return f;
    }

    // `ai_will_do`, `ai_chance` and mean times: a base and the changes whose conditions hold.
    function weight(ast, or = 1) {
      if (!isList(ast)) { const n = ast === undefined ? or : number(ast); return c => valueOf(n, c); }
      const steps = [], more = [];  // more: times in days, months and years, which add up
      let base = null;
      for (const e of ast) {
        if ((e.k === 'base' || e.k === 'factor') && base === null && !more.length) base = number(e.v);
        else if (e.k === 'days' || e.k === 'months' || e.k === 'years') more.push([number(e.v), DAYS_IN[e.k]]);
        else if (e.k === 'factor') { const n = number(e.v); steps.push((w, c) => w * valueOf(n, c)); }
        else if (e.k === 'add') { const n = number(e.v); steps.push((w, c) => w + valueOf(n, c)); }
        else if (e.k === 'modifier' && isList(e.v)) {
          const when = conditions(without(e.v, 'factor', 'add'));
          const by = find(e.v, 'factor'), plus = find(e.v, 'add');
          const f = by && number(by.v), a = plus && number(plus.v);
          steps.push((w, c) => (when(c) === true ? (w + (plus ? valueOf(a, c) || 0 : 0)) * (by ? valueOf(f, c) ?? 1 : 1) : w));
        }
      }
      const start = more.length ? c => more.reduce((n, [x, by]) => n + (valueOf(x, c) || 0) * by, 0) : base === null ? or : base;
      return (c) => { let w = valueOf(start, c) || 0; for (const s of steps) w = s(w, c); return w; };
    }

    /* ----- effects */

    function random() {
      let t = (W.seed = (W.seed + 0x6D2B79F5) | 0);
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    }
    function pick(weights) {
      let sum = 0;
      for (const w of weights) sum += Math.max(0, w);
      if (sum <= 0) return -1;
      let at = random() * sum;
      for (let i = 0; i < weights.length; i++) { at -= Math.max(0, weights[i]); if (at < 0) return i; }
      return weights.length - 1;
    }

    const amount = (apply) => (v) => { const n = number(v); return (c) => { const x = valueOf(n, c); if (x !== null) apply(here(c), x, landlord(c)); }; };
    const setFlag = (box, v) => {
      const name = isList(v) ? get(v, 'flag', '') : v, days = isList(v) ? number(get(v, 'days', '0')) : 0, val = isList(v) ? number(get(v, 'value', '1')) : 1;
      return (c) => { const d = valueOf(days, c); box(c)[name] = { d: W.day, v: valueOf(val, c), ...(d > 0 ? { u: W.day + d } : {}) }; };
    };
    const writable = (c) => (writeState(c.s) || { fl: {} }).fl;
    const clearFlag = (box, v) => (c) => { delete box(c)[isList(v) ? get(v, 'flag', '') : v]; };
    const changeFlag = (box, v) => { const name = get(v, 'flag', ''), n = number(get(v, 'value', '1')); return (c) => { const f = box(c)[name] || (box(c)[name] = { d: W.day, v: 0 }); f.v += valueOf(n, c); }; };

    function addIdea(t, id, days = 0) {
      const c = country(t), idea = ideaOf(id);
      if (!idea) {
        problem(T('Milli ruh bulunamadı: {0}', id));
        if (play.hasGame) return;  // without the game's files it may be one of the game's own
      }
      if (idea && idea.law) for (const other of heldIn(c, idea.cat)) if (other !== id) dropIdea(t, other);
      const isNew = !(id in c.ideas);
      c.ideas[id] = days > 0 ? W.day + days : 0;
      if (isNew) held.clear();
      if (days > 0) W.due = Math.min(W.due, W.day + days);
      touch(t);
      if (idea && idea.gear) renew(t);
      if (isNew && idea) idea.start(self(t));
    }
    function dropIdea(t, id) {
      const c = country(t);
      if (!(id in c.ideas)) return;
      delete c.ideas[id];
      held.clear();
      touch(t);
      const idea = ideaOf(id);
      if (idea && idea.gear) renew(t);
      if (idea) idea.end(self(t));
    }
    const calls = new Map();
    for (const [name, body] of play.onActions || []) { if (!calls.has(name)) calls.set(name, []); calls.get(name).push(body); }
    /* What scripts can hear of. A moment in the middle of something bigger, such as a war that is just being declared,
       waits until that is done: W.later = [[name, to, from, more, temporary variables]] */
    function soon(name, to, from, more, vars) { if (W.running && calls.has(name)) (W.later || (W.later = [])).push([name, to, from, more, vars]); }
    function heed() {
      for (let n = 0; W.later && !settling && n < 50; n++) {
        const list = W.later;
        delete W.later;
        for (const [name, to, from, more, vars] of list) if (name !== 'on_war' && name !== 'on_peace' ? true : Boolean((peek(to) || { wars: NONE }).wars.length) === (name === 'on_war') && exists(to) !== false) onAction(name, to, from, more, vars);
      }
    }
    function shiftSupport(c, group, points) {
      const now = c.pop[group] || 0, next = clamp(now + points, 0, 100), rest = 100 - now;
      for (const g of ideologies) if (g !== group && c.pop[g]) c.pop[g] = rest > 0 ? c.pop[g] * (100 - next) / rest : 0;
      if (rest <= 0 && next < 100) { const other = ideologies.find(g => g !== group); if (other) c.pop[other] = 100 - next; }
      c.pop[group] = next;
    }
    function setRuler(t, group, forced = false) {  // forced: by an overlord
      const c = country(t), old = c.gov;
      if (old === group) return;
      c.gov = group;
      touch(t);
      if (W.running && t === tag) note('gov', T('Yönetim değişti: {0}', ideologyName(group)));
      if (W.running && (t === tag || full || calls.size)) for (const k of forced ? ['on_ruling_party_change_immediate', 'on_ruling_party_change'] : ['on_ruling_party_change_immediate', 'on_government_change', 'on_ruling_party_change']) if (calls.has(k)) { if (settling || forced) soon(k, t, t, undefined, { old_ideology_token: old }); else onAction(k, t, t, undefined, { old_ideology_token: old }); }
      if (isGreat(t) && !c.out && !settling) tell({ k: 'turn', a: t, g: group });
    }
    function war(a, b, silent = false) {
      if (!a || !b || a === b || atWar(a, b)) return;
      for (const [x, y] of [[a, b], [b, a]]) if (!country(x).wars.length) soon('on_war', x, y);
      country(a).wars.push(b); country(b).wars.push(a);
      country(a).beg[b] = country(b).beg[a] = W.day;
      pacts++;
      if (warKnown) for (const [x, y] of [[a, b], [b, a]]) for (const id of Object.keys(country(x).arm)) if (holder(Number(id)) === y) stepBack(x, Number(id));  // guests until today
      if (!silent) note(near(a) || near(b) ? 'war' : 'world', T('Savaş: {0} - {1}', countryName(a), countryName(b)));
    }
    const begun = (t, x) => Math.max(country(t).beg[x] ?? (country(t).at0 || W.start), W.start);
    const near = (t) => (watched ? isGreat(t) : t === tag || allied(t, tag));  // news of these is news for the player
    function peace(a, b) {
      for (const [x, y] of [[a, b], [b, a]]) { const c = peek(x); if (c) { if (c.wars.length === 1 && c.wars[0] === y) soon('on_peace', x, y); c.wars = c.wars.filter(t => t !== y); delete c.agg[y]; delete c.beg[y]; } }
      pacts++;
    }
    function join(t, name, lead) {
      const c = country(t);
      leave(t);
      const f = W.fac[name] || (W.fac[name] = { lead: lead || t, in: [] });
      f.in.push(t);
      c.fac = name;
      pacts++;
      if (isGreat(t)) tell(f.in.length === 1 ? { k: 'bloc', a: t, f: name } : { k: 'joins', a: t, b: f.lead, f: name });
    }
    function leave(t) {
      const c = country(t), f = W.fac[c.fac];
      if (f) { f.in = f.in.filter(x => x !== t); if (!f.in.length) delete W.fac[c.fac]; else if (f.lead === t) { f.lead = f.in[0]; soon('on_assume_faction_leadership', f.lead, t); } }
      c.fac = '';
      pacts++;
      if (warKnown) goHome();  // nobody stays with a friend of yesterday
    }
    function quit(t) { const c = country(t), f = W.fac[c.fac]; if (f) soon('on_leave_faction', t, f.lead); leave(t); }  // of its own will, or thrown out
    function found(t, name) { join(t, name, t); soon('on_faction_formed', t, t); }
    // The people of a state are kept as on the first day, times the growth of its owner: whoever takes it takes as many.
    function sameHeads(s, t) { const more = grown(s.owner) / grown(t); if (more !== 1 && s.mp) s.mp = Math.round(s.mp * more); }
    function giveState(id, t) { const s = writeState(id); if (s && t && (s.owner !== t || s.con)) { if (holder(id) !== t) settleIn(s, id, t); sameHeads(s, t); s.owner = t; delete s.con; owned = heldLists = swaps = null; worked = null; moves++; } }
    // A state that a script gives away. Who is at war and has nothing left is gone, and no troops stay behind.
    function cede(id, t) {
      const old = (stateOf(id) || {}).owner, held = old && holder(id);
      if (!t || (old === t && held === t)) return;
      giveState(id, t);
      if (held !== t) soon('on_state_control_changed', t, held, [id]);
      if (!warKnown) return;
      if (old && old !== t && country(old).wars.length && !heldOrOwned(old)) vanish(old, t, T('Haritadan silindi: {0}', countryName(old)));
      goHome();
      looseEnds();
    }
    function annex(by, t) {
      if (!t || t === by) return;
      if (isGreat(by) && !atWar(by, t) && peoplesOf(t) > 3e6) tell({ k: 'annex', a: by, b: t, id: chief(t) });
      for (const id of [...ownedBy(t)]) giveState(id, by);
      vanish(t, by, T('{0}, {1} ülkesini ilhak etti', countryName(by), countryName(t)));
      goHome();
    }
    // Which state a script means: the one it names, the one it is in, or the first of the country.
    const siteOf = (v, c) => { const at = isList(v) && find(v, 'state') ? who(get(v, 'state'))(c) : typeof c.s === 'number' ? c.s : ownedBy(landlord(c))[0]; return at === undefined ? null : Number(at); };
    // The provinces of `province = 12`, `{ id = 12 id = 13 }` or `{ all_provinces = yes limit_to_coastal = yes }`. Which
    // provinces lie at a border is not known here: those of a state at the border all do.
    function placesOf(v, s, b, c) {
      if (!isList(v)) return v === undefined ? NONE : [String(valueOf(number(v), c) ?? v)];
      const says = (k) => find(v, k) && get(v, k) !== 'no', named = all(v, 'id').map(e => String(valueOf(number(e.v), c) ?? e.v));
      const towns = s.tw || NONE, port = find(v, 'limit_to_victory_point');
      return (named.length ? named : provincesOf(s)).filter(p => (!says('limit_to_coastal') || byTheSea(s, p)) && (!says('limit_to_naval_base') || inProvince(s, 'naval_base', p) > 0)
        && (!says('limit_to_border') || !ground || (nearTo.get(s.id) || NONE).some(x => stateOf(x).owner !== s.owner))
        && (!port || isList(port.v) || towns.some(([t, n]) => t === p && (isNumber(port.v) ? COMPARE[port.op](n, Number(port.v)) : n > 0))));
    }
    const typesOf = (v, s) => (find(v, 'tags') ? words(get(v, 'tags')).flatMap(tag2 => [...yards].filter(([b, y]) => (y.tags || NONE).includes(tag2) && s.b[b]).map(([b]) => b)) : [get(v, 'type', '')].filter(b => b && !isList(b)));
    // `add_building_construction` and `remove_building`. As in the game nothing is built where no place is left,
    // and without `instant_build = yes` it only joins the queue.
    function build(c, v, sign = 1) {
      const id = siteOf(v, c), level = Math.round(valueOf(number(get(v, 'level', '1')), c) || 0) * sign, s = id === null ? null : stateOf(id);
      if (!s) return;
      const wanted = level > 0 && !s.made && (landlord(c) === tag || s.owner === tag);
      for (const b of typesOf(v, s)) {
        const y = yards.get(b), spots = y && y.prov ? (find(v, 'province') ? placesOf(get(v, 'province'), s, b, c) : [siteFor(s, b)]) : [''];
        if (level > 0 && !y && !BUILDING_KEYS.has(b)) problem(T('Bilinmeyen bina: {0}', b));
        for (const p of spots) {
          if (level <= 0) { buildUp(id, b, level, p); continue; }
          const now = p ? inProvince(s, b, p) : s.b[b] || 0, most = y && y.max ? y.max - now : 99, free = y && y.shared && !s.made ? slotsOf(s) - usedSlots(s) : 99, n = Math.max(0, Math.min(level, most, free));
          if (n < level && wanted) problem(free < Math.min(level, most) ? T('{0}: boş yapı yeri yok, {1} yapılamadı ({2} yerine {3})', plain(stateName(id)), buildingName(b), level, Math.max(0, free)) : T('{0}: {1} en yüksek düzeyde', plain(stateName(id)), buildingName(b)));
          if (!n) continue;
          if (get(v, 'instant_build') === 'yes' || !sure(s.owner) || s.made) buildUp(id, b, n, p);
          else { const { que } = country(s.owner), last = que.find(q => q.b === b && q.s === id && !q.was && (q.at || '') === p); if (last) last.n += n; else que.push({ b, s: id, n, p: 0, ...(p ? { at: p } : {}) }); }
        }
      }
    }
    function harmBy(c, v) {
      const id = siteOf(v, c), s = id === null ? null : stateOf(id), n = valueOf(number(get(v, 'damage', '1')), c) || 0, speed = valueOf(number(get(v, 'repair_speed_modifier', '0')), c) || 0;
      if (s) for (const b of typesOf(v, s)) for (const p of (yards.get(b) || NOTHING).prov ? (find(v, 'province') ? placesOf(get(v, 'province'), s, b, c) : [siteFor(s, b)]) : ['']) damage(id, b, n, p, speed);
    }
    // Numbers that a script writes itself: `modifier = { local_manpower = 0.1 }`, or the name of a static modifier.
    const written = (v, c) => (isList(v) ? v.filter(e => !isList(e.v)).map(e => [e.k, Number(valueOf(number(e.v), c)) || 0]) : v);
    const untilOf = (v, c) => { const d = isList(v) && find(v, 'days') ? valueOf(number(get(v, 'days')), c) || 0 : 0; if (d) W.due = Math.min(W.due, W.day + d); return d ? W.day + d : 0; };
    // State modifiers can change what its owner has.
    const changed = (s) => { sums.delete(s.id); spare[0].delete(s.id); touch(s.owner); if (s.con) touch(s.con); };
    function leaderFrom(id, role) {
      const who = parse(play.characters[id] || '');
      const portraits = get(who, 'portraits', []), set = get(portraits, 'civilian', get(portraits, 'army', []));
      return {
        id, name: text(get(who, 'name', id)) || get(who, 'name', id), ideology: get(role, 'ideology', ''), pic: get(set, 'large', ''),
        traits: words(get(role, 'traits', [])), desc: get(role, 'desc', ''),
      };
    }
    function employ(t, id, always, wanted) {
      const c = country(t);
      c.men[id] = 1;
      if (play.characters[id] === undefined) return;
      if (t === tag) enlist2(id, c);
      for (const role of all(parse(play.characters[id]), 'country_leader')) {
        const group = groupOf(get(role.v, 'ideology', ''));
        if (wanted && wanted !== group && wanted !== get(role.v, 'ideology')) continue;
        if (always || !c.leads[group]) c.leads[group] = leaderFrom(id, role.v);
      }
      touch(t);
    }
    // A value that may also be a country or a state.
    const scoped = (value) => (!isList(value) && !isNumber(value) && scopeKey(value)) || number(value);
    // `{ array = x value = y }` or `{ x = y }`
    const listAndValue = (v) => (find(v, 'array') ? [get(v, 'array'), get(v, 'value')] : [(v[0] || {}).k || '', (v[0] || {}).v]);
    const items = (at, c, write, temp) => { const box = temp || `${at.key}^` in c.t ? c.t : write ? at.write(c) : at.read(c); return box[`${at.key}^`] || (write ? (box[`${at.key}^`] = [...listOf(at, c)]) : listOf(at, c)); };
    const listEffect = (temp, change) => (v) => {
      const [name, value] = isList(v) ? listAndValue(v) : [v], at = place(name || ''), n = value === undefined ? c => c.s : scoped(value), index = isList(v) && find(v, 'index') ? number(get(v, 'index')) : null;
      return (c) => { const x = valueOf(n, c); if (value === undefined || (x !== undefined && x !== null)) change(items(at, c, true, temp), x, index === null ? null : valueOf(index, c)); };  // nobody is not put on a list
    };
    const LIST_EFFECTS = {
      add_to: (list, x, i) => { if (i === null) list.push(x); else list.splice(i, 0, x); }, clear: (list) => { list.length = 0; },
      remove_from: (list, x, i) => { const n = i === null ? list.indexOf(x) : i; if (n >= 0 && n < list.length) list.splice(n, 1); },
      resize: (list, x, i) => { const size = clamp(Math.round(i ?? x) || 0, 0, 5000); while (list.length < size) list.push(0); list.length = size; },
    };
    // `for_each_loop` and its relatives: the value and its place are temporary variables of the body.
    const LOOP_KEYS = ['array', 'value', 'index', 'break', 'limit', 'start', 'end', 'compare', 'add', 'tooltip'];
    const loop = (v, scope) => {
      const at = place(get(v, 'array', '')), value = get(v, 'value', 'v'), index = get(v, 'index', 'i'), stop = get(v, 'break', 'break'), when = conditions(get(v, 'limit', [])), run = effects(without(v, ...LOOP_KEYS));
      return (c) => {
        const list = [...items(at, c)];
        for (let i = 0; i < list.length && i < 1000; i++) {
          const x = scope ? into(c, list[i]) : c;
          c.t[index] = i;
          if (!scope) c.t[value] = list[i];
          if (when(x) === false) continue;
          run(x);
          if (c.t[stop]) { delete c.t[stop]; break; }
        }
      };
    };
    // Script written by a script: every [NAME] in the text is filled in, then it runs.
    const meta = (v, c) => {
      if (!isList(v)) return [];
      const code = get(v, 'text', []);
      const words = new Map(v.filter(e => e.k !== 'text' && e.k !== 'debug' && !isList(e.v)).map(e => [e.k, plain(fill(e.v.replace(/^"|"$/g, ''), c))]));
      return parse((isList(code) ? code.map(source).join(' ') : code).replace(/\[([\w.]+)\]/g, (m, k) => words.get(k) ?? m).replace(/"([\w.@^:]+)"/g, '$1'));
    };
    const rolesOf = (c, who, slot) => [...people.values(), ...Object.keys(c.roles).filter(id => c.roles[id] && !people.has(id)).map(ideaOf)].filter(i => i.person === who && (!slot || i.cat === slot));
    // An advisor by idea token or by character.
    const advisor = (v, c) => { const id = isList(v) ? get(v, 'character', get(v, 'idea_token', '')) : v, i = ideaOf(id); return i && i.job ? i : rolesOf(here(c), id, isList(v) ? get(v, 'slot', '') : '')[0]; };
    const setVariable = (combine, temp) => (v) => {
      const pairs = get(v, 'var') !== undefined ? [[get(v, 'var'), get(v, 'value', '0')]] : without(v, 'tooltip').filter(e => e.k).map(e => [e.k, e.v]);
      const jobs = pairs.map(([name, value]) => {
        const at = place(name), n = scoped(value), cut = at.key.indexOf('^');
        if (cut > 0) {
          const list = `${at.key.slice(0, cut)}^`, index = number(at.key.slice(cut + 1));
          return (c) => { const i = valueOf(index, c), by = valueOf(n, c) ?? 0, box = temp || list in c.t ? c.t : at.write(c), items = box[list] || (box[list] = []); items[i] = combine(items[i] || 0, by); };
        }
        return (c) => { const by = valueOf(n, c) ?? 0, box = temp ? c.t : at.write(c); box[at.key] = combine(box[at.key] || 0, by); };
      });
      return (c) => { for (const j of jobs) j(c); };
    };
    const VARIABLE = {
      set: (a, b) => b, add_to: (a, b) => a + b, subtract_from: (a, b) => a - b, multiply: (a, b) => a * b, divide: (a, b) => (b ? a / b : a),
      multiply_temp: (a, b) => a * b, divide_temp: (a, b) => (b ? a / b : a), modulo: (a, b) => (b ? a % b : a),
    };

    // Happens in the game, but nothing that is simulated depends on it.
    const SILENT = new Set(['custom_effect_tooltip', 'effect_tooltip', 'log', 'show_ideas_tooltip', 'unlock_decision_tooltip',
      'unlock_decision_category_tooltip', 'custom_override_tooltip', 'tooltip', 'show_mio_tooltip', 'play_song',
      'reset_state_name', 'set_keyed_oob', 'set_convoys', 'goto_province', 'goto_state', 'hidden_trigger',
      'save_global_event_target_as_tooltip', 'major',
      // Names of places, sounds and figures on the map: nothing here depends on them.
      'set_province_name', 'reset_province_name', 'sound_effect', 'scoped_sound_effect', 'scoped_play_song', 'event_option_tooltip', 'news_event_tooltip',
      'show_unit_leaders_tooltip', 'unlock_mio_policy_tooltip', 'unlock_military_industrial_organization_tooltip', 'activate_shine_on_focus', 'deactivate_shine_on_focus', 'print_variables',
      'add_history_entry', 'add_raid_history_entry', 'add_unit_medal_to_latest_entry', 'force_update_map_mode', 'mark_technology_tree_layout_dirty', 'set_power_balance_gfx', 'select_tech_tree_icon_origin',
      'activate_mission_tooltip', 'character_list_tooltip', 'unlock_mio_trait_tooltip', 'ai_message', 'career_profile_step_missiolini',
      'randomize_weather', 'create_entity', 'destroy_entity', 'set_entity_animation', 'set_entity_movement', 'set_entity_position', 'set_entity_rotation', 'set_entity_scale']);
    // Real changes that are shown and logged, but have no numbers here to act on.
    const NOTED = new Set(['add_mines',
      'add_daily_mastery', 'add_mastery_bonus',
      'set_party_name', 'country_lock_all_division_template', 'starting_train_buffer', 'strategic_province_location', 'strategic_state_location']);

    /* Railways are laid from state to state. Those that the game starts with are not read: a connection that is not known here is asked. */
    let homes = null;  // province -> its state
    const homeOf = (p) => { if (!homes) { homes = new Map(); for (const s of baseStates.values()) for (const x of provincesOf(s)) homes.set(x, s.id); } return homes.get(String(p)); };
    function trackOf(v) {
      const one = (k) => { const e = find(v, `${k}_state`) || find(v, `${k}_province`); if (!e) return null; const n = scopeKey(e.v), is = e.k.endsWith('_state'); return (c) => (is ? n && n(c) : homeOf(e.v)); };
      const from = one('start'), to = one('target'), path = words(get(v, 'path', []));
      return (c, over = (id) => friends(landlord(c), holder(id))) => {
        const out = [], put = (id) => { if (id !== undefined && stateOf(id) && !out.includes(id)) out.push(id); };
        if (path.length) { for (const p of path) put(homeOf(p)); return out; }
        const a = from && from(c), b = to && to(c);
        if (!stateOf(a) || !stateOf(b)) return out;
        const before = new Map([[a, 0]]), list = [a];
        for (const id of ground ? list : NONE) { if (id === b) break; for (const n of nearTo.get(id) || NONE) if (!before.has(n) && (n === b || over(n))) { before.set(n, id); list.push(n); } }
        if (!before.has(b)) return ground && a !== b ? out : (put(a), put(b), out);
        for (let id = b; id; id = before.get(id)) out.unshift(id);
        return out;
      };
    }
    const layTrack = (v, add) => { const way = trackOf(v), level = number(get(v, 'level', '1')); return (c) => {
      const list = way(c), n = clamp(Math.round(valueOf(level, c) || 1), 1, 5);
      if (!list.length) problem(T('Demiryolunun geçeceği eyaletler bulunamadı.'));
      for (const id of list) { const s = writeState(id), now = s.b.rail_way || 0; if (add ? now < n : now !== n) s.b = { ...s.b, rail_way: n }; }
      if (moving) stir();
    }; };
    const byRail = (v) => { const way = trackOf(v); return (c) => { const list = way(c, id => (stateOf(id).b.rail_way || 0) > 0); return list.length && list.every(id => (stateOf(id).b.rail_way || 0) > 0) ? true : null; }; };
    // How well a doctrine is known: kept by the name of the sub-doctrine, the track or the folder that a script gives.
    const mastered = (v) => ['sub_doctrine', 'subdoctrine', 'grand_doctrine', 'track', 'folder'].map(k => get(v, k)).find(Boolean) || '';
    Object.assign(TRIGGERS, {
      has_railway_connection: byRail, has_railway_level: v => { const id = scopeKey(get(v, 'state', 'THIS')), n = Number(get(v, 'level', '1')); return (c) => { const s = stateOf(id && id(c)); return s && (s.b.rail_way || 0) >= n ? true : null; }; },
      can_build_railway: v => { const way = trackOf(v); return (c) => (way(c).length > 0 ? true : ground ? false : null); },
      has_mastery: v => { const of = mastered(v), e = find(v, 'amount') || find(v, 'value') || { op: '=', v: '1' }, n = number(e.v); return (c) => ((((here(c).ms || NOTHING)[of] || 0) >= (valueOf(n, c) || 0) && e.op !== '<' && e.op !== '<=') || null); },
    });

    // How the computer stands at a front towards one country.
    const frontPlan = v => { const t = toTag(get(v, 'id', get(v, 'tag', ''))), front = get(v, 'type', '') === 'front_control', order = get(v, 'execute_order', ''); return (c) => { const x = front && order ? t(c) : ''; if (!x) return; if (order === 'no') here(c).post[x] = 'hold'; else delete here(c).post[x]; }; };
    const EFFECTS = {
      build_railway: v => layTrack(v, true), set_railway_level: v => layTrack(v, false),
      add_mastery: v => { const of = mastered(v), n = number(get(v, 'amount', get(v, 'value', '0'))); return (c) => { const x = here(c); x.ms = { ...x.ms, [of]: Math.max(0, ((x.ms || NOTHING)[of] || 0) + (valueOf(n, c) || 0)) }; }; },
      modify_tech_sharing_bonus: v => { const id = get(v, 'id', ''), n = number(get(v, 'bonus', get(v, 'research_sharing_per_country_bonus', '0'))); return (c) => { W.shr = { ...W.shr, [id]: round2(((W.shr || NOTHING)[id] || 0) + (valueOf(n, c) || 0)) }; }; },
      add_equipment_to_stockpile: v => { const id = get(v, 'type', ''), n = number(get(v, 'amount', '0')); return (c) => { const x = here(c), some = Math.round(valueOf(n, c) || 0), t = landlord(c); if (full && t !== tag) x.pot = clamp((x.pot || 0) + some * ((gearOf(newestModel(t, id)) || {}).cost || inherited(id, 'cost') || 0), 0, 40000); else putStock(x, id, some); }; },
      send_equipment: v => { const id = get(v, 'type', get(v, 'equipment', '')), n = number(get(v, 'amount', '0')), t = toTag(get(v, 'target', '')); return (c) => { const x = t(c), some = takeStock(here(c), id, Math.round(valueOf(n, c) || 0)); if (x && some) putStock(country(x), id, some); }; },
      add_equipment_production: v => (c) => {
        const what = get(v, 'equipment', []), type = get(what, 'type', ''), named = `${type}#${get(what, 'version_name', '')}`;
        if (landlord(c) === tag) makeLine(country(tag).own[named] ? named : type, Number(get(v, 'requested_factories', '1')) || 1, clamp((Number(get(v, 'efficiency', '0')) || 0) / 100, 0, 1));
      },
      create_equipment_variant: v => (c) => design(v, c), division_template: v => (c) => template(v, c),
      create_unit: v => { const m = /division_template\s*=\s*\\?"([^"\\]+)/.exec(get(v, 'division', '')), t = toTag(get(v, 'owner', 'THIS')), n = Math.max(1, Number(get(v, 'count', '1')) || 1); return (c) => { if (m) recruit(t(c) || landlord(c), m[1], n, c.s); }; },
      delete_unit: v => {
        const t = isList(v) ? get(v, 'division_template') : '', back = isList(v) && get(v, 'disband') === 'yes';
        if (!t && isList(v) && find(v, 'id')) { const e = { k: 'delete_unit', op: '=', v }; return () => miss(e); }  // divisions have no numbers of their own here
        const at = isList(v) && find(v, 'state') ? who(get(v, 'state')) : null;
        return (c) => { if (at) dismissAt(landlord(c), at(c), t, back); else if (landlord(c) === tag) disband(here(c), t, back); else dismissAt(landlord(c), 0, t, back); };
      },
      delete_units: v => EFFECTS.delete_unit(v),
      delete_unit_template_and_units: v => { const t = get(v, 'division_template', ''), back = get(v, 'disband') === 'yes'; return (c) => { const x = here(c); disband(x, t, back); delete x.tpl[t]; }; },
      ...Object.fromEntries(['oob', 'set_oob', 'set_naval_oob', 'set_air_oob'].map(k => [k, v => (c) => { const x = here(c); (x.oob || (x.oob = {}))[k === 'oob' ? 'set_oob' : k] = v; }])),
      load_oob: v => (c) => { if (landlord(c) === tag) deploy(v); },
      add_political_power: amount((x, n) => { x.pp += n; }), set_political_power: amount((x, n) => { x.pp = n; }),
      add_stability: amount((x, n) => { x.st = clamp(x.st + n, 0, 1); }), set_stability: amount((x, n) => { x.st = n; }),
      add_war_support: amount((x, n) => { x.ws = clamp(x.ws + n, 0, 1); }), set_war_support: amount((x, n) => { x.ws = n; }),
      add_manpower: amount((x, n) => { x.mp += n; }), add_command_power: amount((x, n, t) => { x.cp = clamp(x.cp + n, 0, mostCommand(t)); }),
      army_experience: amount((x, n) => { x.xp[0] = clamp(x.xp[0] + n, 0, 500); }), navy_experience: amount((x, n) => { x.xp[1] = clamp(x.xp[1] + n, 0, 500); }), air_experience: amount((x, n) => { x.xp[2] = clamp(x.xp[2] + n, 0, 500); }),
      set_army_experience: amount((x, n) => { x.xp[0] = n; }), set_navy_experience: amount((x, n) => { x.xp[1] = n; }), set_air_experience: amount((x, n) => { x.xp[2] = n; }),
      // The game counts fuel in units forty times as small.
      add_fuel: amount((x, n) => { if (fuelKnown && x === country(tag)) { const fu = tank(tag, 0.5); fu[0] = clamp(fu[0] + n / 40, 0, fu[3]); } }), set_fuel_ratio: amount((x, n) => { if (fuelKnown && x === country(tag)) { const fu = tank(tag); fu[0] = round2(fu[3] * clamp(n, 0, 1)); } }),
      add_doctrine_cost_reduction: v => (c) => { here(c).less.push({ name: get(v, 'name', ''), by: clamp(valueOf(number(get(v, 'cost_reduction', '0')), c) || 0, 0, 1), n: Number(get(v, 'uses', '1')) || 1, cats: [...all(v, 'category'), ...all(v, 'technology')].map(e => e.v) }); },
      army_leader_xp: amount((x, n) => { if (x === country(tag)) for (const id in x.gen) if (x.gen[id].k === 'land') x.gen[id].x += n; }),
      ...Object.fromEntries(Object.entries({ create_corps_commander: 'corps_commander', create_field_marshal: 'field_marshal', create_navy_leader: 'navy_leader' }).map(([k, role]) => [k, v => (c) => { if (here(c) === country(tag)) newCommander(ROLES[role], { ...commander(ROLES[role], v), n: get(v, 'name', '') || personName(get(v, 'id', '')) }); }])),
      ...Object.fromEntries(Object.entries({ add_corps_commander_role: 'corps_commander', add_field_marshal_role: 'field_marshal', add_naval_commander_role: 'navy_leader' }).map(([k, role]) => [k, v => (c) => {
        const x = here(c), id = get(v, 'character', ''), old = x.gen[id], next = commander(ROLES[role], v);
        if (x !== country(tag) || !id) return;
        if (!old) x.gen[id] = next;
        else if (old.k === next.k) Object.assign(old, { m: old.m || next.m, s: Math.max(old.s, next.s), t: [...new Set([...old.t, ...next.t])] });  // who commands already only gains
        leads.clear();
      }])),
      add_research_slot: amount((x, n) => { x.slots += n; }), set_research_slots: amount((x, n) => { x.slots = n; }),
      add_threat: v => { const n = number(v); return (c) => { W.threat = clamp(W.threat + valueOf(n, c), 0, 100); }; },
      add_named_threat: v => EFFECTS.add_threat(get(v, 'threat', '0')),
      add_ideas: v => { const list = words(v).map(spelled); return (c) => { for (const id of list) addIdea(landlord(c), id(c)); }; },
      add_idea: v => EFFECTS.add_ideas(v), remove_idea: v => EFFECTS.remove_ideas(v),
      remove_ideas: v => { const list = words(v).map(spelled); return (c) => { for (const id of list) dropIdea(landlord(c), id(c)); }; },
      swap_ideas: v => { const a = get(v, 'remove_idea', ''), b = get(v, 'add_idea', ''); return (c) => { const t = landlord(c); if (a) dropIdea(t, a); if (b) addIdea(t, b); }; },
      add_timed_idea: v => { const id = spelled(get(v, 'idea', '')), n = spanOf(v); return c => addIdea(landlord(c), id(c), n(c)); },
      // What another country may dig here: all of it, or the named resources.
      give_resource_rights: v => {
        const to = toTag(get(v, 'receiver', '')), at = who(get(v, 'state', 'THIS')), only = words(get(v, 'resources', []));
        return (c) => { const t = to(c), s = t ? writeState(at(c)) : null; if (s) { s.rg = { ...s.rg, ...(only.length ? Object.fromEntries(only.map(k => [k, t])) : { '*': t }) }; W.rg = 1; moves++; } };
      },
      remove_resource_rights: v => { const at = who(isList(v) ? get(v, 'state', 'THIS') : v); return (c) => { const s = writeState(at(c)); if (s) { delete s.rg; moves++; } }; },
      send_embargo: v => { const t = toTag(isList(v) ? get(v, 'target', '') : v); return (c) => { const x = t(c); if (x) here(c).emb = { ...here(c).emb, [x]: 1 }; }; },
      break_embargo: v => { const t = toTag(isList(v) ? get(v, 'target', '') : v); return (c) => { const x = t(c), { emb } = here(c); if (x && emb) { here(c).emb = { ...emb }; delete here(c).emb[x]; } }; },
      add_legitimacy: amount((x, n) => { x.leg = clamp((x.leg || 0) + n, 0, 100); }), set_legitimacy: amount((x, n) => { x.leg = clamp(n, 0, 100); }),
      add_collaboration: v => { const t = toTag(get(v, 'target', '')), n = number(get(v, 'value', '0')); return (c) => { const x = t(c), all = here(c).col || NOTHING; if (x) here(c).col = { ...all, [x]: clamp((all[x] || 0) + (valueOf(n, c) || 0), 0, 1) }; }; },
      set_collaboration: v => { const t = toTag(get(v, 'target', '')), n = number(get(v, 'value', '0')); return (c) => { const x = t(c); if (x) here(c).col = { ...here(c).col, [x]: clamp(valueOf(n, c) || 0, 0, 1) }; }; },
      modify_timed_idea: v => { const id = get(v, 'idea', ''), n = spanOf(v); return (c) => { const x = here(c).ideas; if (x[id]) { x[id] += n(c); W.due = 0; } }; },
      set_country_flag: v => setFlag(c => here(c).fl, v), clr_country_flag: v => clearFlag(c => here(c).fl, v), modify_country_flag: v => changeFlag(c => here(c).fl, v),
      set_global_flag: v => setFlag(() => W.gf, v), clr_global_flag: v => clearFlag(() => W.gf, v), modify_global_flag: v => changeFlag(() => W.gf, v),
      set_state_flag: v => setFlag(writable, v), clr_state_flag: v => clearFlag(writable, v), modify_state_flag: v => changeFlag(writable, v),
      country_event: v => fireLater(v), news_event: v => fireLater(v), state_event: v => fireLater(v),
      hidden_effect: v => effects(v),
      random: v => { const n = number(get(v, 'chance', '100')), f = effects(without(v, 'chance')); return (c) => { const need = valueOf(n, c), hit = random() * 100 < need; if (rec !== null) rec.luck = [need, hit ? 1 : 0]; if (hit) f(c); }; },
      random_list: (v) => {
        const items = v.filter(e => isList(e.v) && e.k).map(e => ({ w: weight([{ k: 'base', op: '=', v: e.k }, ...all(e.v, 'modifier')]), f: effects(without(e.v, 'modifier')) }));
        return (c) => { const odds = items.map(x => x.w(c) || 0), i = pick(odds); if (rec !== null) rec.drawn = [i, odds]; if (i >= 0) items[i].f(c); };
      },
      set_politics: v => (c) => { const t = landlord(c), x = country(t), g = get(v, 'ruling_party'); if (g) setRuler(t, groupOf(g)); const e = get(v, 'elections_allowed'); if (e) x.elections = e === 'yes'; const f = get(v, 'election_frequency'); if (f) x.every = Number(f); const l = get(v, 'last_election'); if (l) x.voted = dayOf(l); },
      set_popularities: v => (c) => { const x = here(c); x.pop = {}; for (const e of v) if (e.k) x.pop[groupOf(e.k)] = Number(e.v) || 0; },
      add_popularity: v => { const g = get(v, 'ideology', ''), n = number(get(v, 'popularity', '0')); const s = scopeKey(g); return (c) => shiftSupport(here(c), s ? here(into(c, s(c))).gov : g === 'ROOT' ? country(c.r).gov : groupOf(g), (valueOf(n, c) || 0) * 100); },
      hold_election: () => (c) => { const x = here(c); let best = x.gov; for (const g in x.pop) if (x.pop[g] > (x.pop[best] || 0)) best = g; setRuler(landlord(c), best); onAction('on_new_term_election', landlord(c)); },
      set_party_rule: () => nothing,
      create_country_leader: v => (c) => { const x = here(c), ideology = get(v, 'ideology', ''), pic = get(v, 'picture', ''); x.leads[groupOf(ideology)] = { name: text(get(v, 'name', '')) || get(v, 'name', ''), ideology, pic: pic && !/[/\\]|^GFX_/.test(pic) ? `gfx/leaders/${landlord(c)}/${pic}` : pic, traits: words(get(v, 'traits', [])), desc: get(v, 'desc', '') }; touch(landlord(c)); },
      recruit_character: v => (c) => employ(landlord(c), v, false),
      promote_character: v => (c) => employ(landlord(c), isList(v) ? get(v, 'character', '') : v, true, isList(v) ? get(v, 'ideology') : undefined),
      add_country_leader_role: v => (c) => { const id = get(v, 'character', ''), role = get(v, 'country_leader', []); if (get(v, 'promote_leader') !== 'yes') return; here(c).leads[groupOf(get(role, 'ideology', ''))] = leaderFrom(id, role); touch(landlord(c)); },
      retire_country_leader: () => (c) => { const x = here(c); delete x.leads[x.gov]; touch(landlord(c)); }, kill_country_leader: v => EFFECTS.retire_country_leader(v),
      retire_character: v => (c) => { const t = landlord(c), x = here(c); delete x.men[v]; delete x.gen[v]; leads.clear(); for (const g in x.leads) if (x.leads[g].id === v) delete x.leads[g]; for (const id in x.ideas) if ((ideaOf(id) || {}).person === v) dropIdea(t, id); touch(t); },
      add_country_leader_trait: v => (c) => { const x = here(c), l = isList(v) && find(v, 'ideology') ? x.leads[groupOf(get(v, 'ideology'))] : leaderOf(landlord(c)), id = isList(v) ? get(v, 'trait', '') : v; if (l && !(l.traits || NONE).includes(id)) { l.traits = [...(l.traits || []), id]; touch(landlord(c)); } },
      remove_country_leader_trait: v => (c) => { const x = here(c), l = isList(v) && find(v, 'ideology') ? x.leads[groupOf(get(v, 'ideology'))] : leaderOf(landlord(c)), id = isList(v) ? get(v, 'trait', '') : v; if (l) { l.traits = (l.traits || []).filter(t => t !== id); touch(landlord(c)); } },
      set_country_leader_ideology: v => (c) => { const l = leaderOf(landlord(c)); if (l) l.ideology = v; },
      set_cosmetic_tag: v => (c) => { here(c).cos = v; }, drop_cosmetic_tag: () => (c) => { here(c).cos = ''; },
      set_capital: v => (c) => { here(c).cap = Number(isList(v) ? get(v, 'state', '0') : v); pacts++; }, capital: v => EFFECTS.set_capital(v),
      set_technology: v => (c) => { for (const e of v) if (e.k && e.k !== 'popup') { if (e.v === '0') delete here(c).tech[e.k]; else here(c).tech[e.k] = 1; } touchTech(landlord(c)); },
      add_tech_bonus: v => (c) => { if (landlord(c) !== tag && full) return; here(c).bon.push({ name: get(v, 'name', ''), n: Number(get(v, 'uses', '1')) || 1, b: valueOf(number(get(v, 'bonus', '0')), c) || 0, a: valueOf(number(get(v, 'ahead_reduction', '0')), c) || 0, cats: all(v, 'category').flatMap(e => words(e.v)), techs: all(v, 'technology').flatMap(e => words(e.v)) }); },
      add_resource: v => { const type = get(v, 'type', ''), n = number(get(v, 'amount', '0')), at = find(v, 'state') ? who(get(v, 'state')) : null; return (c) => { const id = at ? at(c) : c.s, s = typeof id === 'number' ? writeState(id) : null; if (s && find(v, 'days')) { s.sm = [...(s.sm || NONE), [[[`temporary_state_resource_${type}`, valueOf(n, c) || 0]], untilOf(v, c)]]; changed(s); } else if (s) (s.r = { ...s.r })[type] = Math.max(0, (s.r[type] || 0) + (valueOf(n, c) || 0)); else here(c).res[type] = (here(c).res[type] || 0) + (valueOf(n, c) || 0); }; },
      add_advisor_role: v => { const id = get(v, 'character', ''), role = get(v, 'advisor', []), text = role.map(source).join(' '), token = get(role, 'idea_token', `${id}_${get(role, 'slot', '')}`); return (c) => { const x = here(c); x.men[id] = 1; x.roles[token] = [id, text]; held.clear(); touch(landlord(c)); if (get(v, 'activate') === 'yes') addIdea(landlord(c), token); }; },
      remove_advisor_role: v => { const id = get(v, 'character', ''), slot = get(v, 'slot', ''); return (c) => { const x = here(c); for (const i of rolesOf(x, id, slot)) { dropIdea(landlord(c), i.id); x.roles[i.id] = 0; } }; },
      activate_advisor: v => (c) => { const i = advisor(v, c); if (i) { here(c).men[i.person] = 1; addIdea(landlord(c), i.id); } else problem(T('Danışman bulunamadı: {0}', isList(v) ? get(v, 'character', '') : v)); },
      deactivate_advisor: v => (c) => { const i = advisor(v, c); if (i) dropIdea(landlord(c), i.id); },
      set_power_balance: v => (c) => {
        const id = get(v, 'id', ''), b = bops.get(id);
        if (!b) { problem(T('Güç dengesi bulunamadı: {0}', id)); return; }
        const old = here(c).bop[id], at = find(v, 'set_value') ? valueOf(number(get(v, 'set_value')), c) || 0 : old && get(v, 'set_default') !== 'yes' ? old.v : b.start;
        here(c).bop[id] = { v: clamp(at, -1, 1), l: get(v, 'left_side', old ? old.l : b.left), r: get(v, 'right_side', old ? old.r : b.right), m: old ? old.m : {} };
        touch(landlord(c));
      },
      remove_power_balance: v => (c) => { delete here(c).bop[isList(v) ? get(v, 'id', '') : v]; touch(landlord(c)); },
      add_power_balance_value: v => { const id = get(v, 'id', ''), n = number(get(v, 'value', '0')); return (c) => { const b = here(c).bop[id]; if (b) setBalance(landlord(c), id, b.v + (valueOf(n, c) || 0)); }; },
      add_power_balance_modifier: v => (c) => { const b = here(c).bop[get(v, 'id', '')]; if (b) { b.m[get(v, 'modifier', '')] = 1; touch(landlord(c)); } },
      remove_power_balance_modifier: v => (c) => { const b = here(c).bop[get(v, 'id', '')]; if (b) { delete b.m[get(v, 'modifier', '')]; touch(landlord(c)); } },
      remove_all_power_balance_modifiers: v => (c) => { const b = here(c).bop[isList(v) ? get(v, 'id', '') : v]; if (b) { b.m = {}; touch(landlord(c)); } },
      add_building_construction: v => c => build(c, v), remove_building: v => c => build(c, v, -1), damage_building: v => c => harmBy(c, v),
      construct_building_in_random_province: v => (c) => { const s = writeState(c.s); if (s) for (const e of v) if (!isList(e.v)) { const list = provincesOf(s).filter(p => !(yards.get(e.k) || NOTHING).coast || byTheSea(s, p)); setLevel(c.s, e.k, valueOf(number(e.v), c) || 0, list[Math.floor(random() * list.length)]); } },
      modify_building_resources: v => { const b = get(v, 'building', ''), r = get(v, 'resource', ''), n = number(get(v, 'amount', '0')); return (c) => { const x = here(c); x.brs = { ...x.brs, [b]: { ...(x.brs || NOTHING)[b] } }; x.brs[b][r] = (x.brs[b][r] || 0) + (valueOf(n, c) || 0); touch(landlord(c)); }; },
      add_state_modifier: v => { const what = find(v, 'modifier') ? get(v, 'modifier') : v; return (c) => { const s = writeState(siteOf(v, c)); if (s) { s.sm = [...(s.sm || NONE), [written(what, c), untilOf(v, c)]]; changed(s); } }; },
      add_province_modifier: v => (c) => {
        const s = writeState(siteOf(v, c)), until = s ? untilOf(v, c) : 0;
        if (s) for (const p of placesOf(get(v, 'province', []), s, '', c)) { s.pm = { ...s.pm, [p]: { ...(s.pm || NOTHING)[p] } }; for (const m of words(get(v, 'static_modifiers', []))) s.pm[p][m] = until; }
      },
      remove_province_modifier: v => (c) => {
        const s = writeState(siteOf(v, c));
        if (s && s.pm) for (const p of placesOf(get(v, 'province', []), s, '', c)) if (s.pm[p]) { s.pm = { ...s.pm, [p]: { ...s.pm[p] } }; for (const m of words(get(v, 'static_modifiers', []))) delete s.pm[p][m]; if (!Object.keys(s.pm[p]).length) delete s.pm[p]; }
      },
      set_occupation_law: v => (c) => { const law = v === 'default_law' ? '' : v; if (typeof c.s === 'number') { const s = writeState(c.s); if (s) { if (law) s.law = law; else delete s.law; changed(s); } } else { const by = c.p && typeof c.p.s === 'string' ? c.p.s : c.s, x = country(by); x.laws = { ...x.laws, [by === c.s ? '' : c.s]: law }; if (!law) delete x.laws[by === c.s ? '' : c.s]; sums.clear(); } },
      set_garrison_strength: v => { const n = number(v); return (c) => { const s = writeState(c.s); if (s) s.gar = clamp(valueOf(n, c) || 0, 0, 1); }; },
      add_resistance_target: v => { const n = number(isList(v) ? get(v, 'amount', '0') : v); return (c) => { const s = writeState(c.s); if (s) { s.sm = [...(s.sm || NONE), [[['resistance_target', (valueOf(n, c) || 0) / 100]], untilOf(v, c), ...(isList(v) && find(v, 'id') ? [get(v, 'id')] : [])]]; changed(s); } }; },
      remove_resistance_target: v => (c) => { const s = writeState(c.s); if (s && s.sm) { s.sm = s.sm.filter(m => m[2] === undefined || m[2] !== (isList(v) ? get(v, 'id', '') : v)); changed(s); } },
      add_offsite_building: v => (c) => { const x = here(c), type = get(v, 'type', ''); x.offs[type] = (x.offs[type] || 0) + Number(get(v, 'level', '1')); respent(landlord(c)); },
      add_extra_state_shared_building_slots: v => { const n = number(v); return (c) => { const s = writeState(typeof c.s === 'number' ? c.s : ownedBy(c.s)[0]); if (s) { s.slots += valueOf(n, c) || 0; works++; } }; },
      set_state_category: v => (c) => { const s = writeState(c.s); if (!s) return; if (kindKnown(v)) { s.slots += slotsOfKind(v) - slotsOfKind(s.cat); s.cat = v; changed(s); } else problem(T('Bilinmeyen eyalet kategorisi: {0}', v)); },
      set_state_name: v => (c) => { const s = writeState(c.s); if (s) s.label = text(isList(v) ? '' : v) || (isList(v) ? s.label : v); },
      add_core_of: v => { const t = toTag(v); return (c) => { const s = writeState(c.s); if (s && !s.cores.includes(t(c))) { s.cores.push(t(c)); athome(s, c.s); } }; },
      remove_core_of: v => { const t = toTag(v); return (c) => { const s = writeState(c.s); if (s) s.cores = s.cores.filter(x => x !== t(c)); }; },
      add_state_core: v => { const id = who(v); return (c) => { const s = writeState(id(c)); if (s && !s.cores.includes(landlord(c))) { s.cores.push(landlord(c)); athome(s, id(c)); } }; },
      remove_state_core: v => { const id = who(v); return (c) => { const s = writeState(id(c)); if (s) s.cores = s.cores.filter(x => x !== landlord(c)); }; },
      add_claim_by: v => { const t = toTag(v); return c => claim(c.s, t(c), true); }, remove_claim_by: v => { const t = toTag(v); return c => claim(c.s, t(c), false); }, add_state_claim: v => { const id = who(v); return c => claim(id(c), landlord(c), true); }, remove_state_claim: v => { const id = who(v); return c => claim(id(c), landlord(c), false); },
      owner: v => { const t = toTag(v); return c => { if (typeof c.s === 'number') cede(c.s, t(c)); }; }, controller: v => { const t = toTag(v); return c => { if (typeof c.s === 'number' && t(c)) setHolder(c.s, t(c)); }; },
      victory_points: v => (c) => { const [, n] = words(v).map(Number), s = n > 0 ? writeState(c.s) : null; if (s) { s.vp = (s.vp || 0) + n; moves++; } }, set_victory_points: v => (c) => {
        const s = writeState(c.s), p = Number(get(v, 'province', '0')), n = Math.max(0, Number(get(v, 'value', '0')) || 0);
        if (!s) return;
        const list = s.tw || NONE, old = (list.find(x => x[0] === p) || NONE)[1] || 0;
        s.tw = [...list.filter(x => x[0] !== p), ...(n ? [[p, n]] : [])].sort((a, b) => b[1] - a[1]);
        s.vp = Math.max(0, (s.vp || 0) - old + n); moves++;
      },
      add_victory_points: v => (c) => { const s = writeState(c.s), n = Number(get(v, 'value', '0')); if (s) { s.vp = Math.max(0, (s.vp || 0) + n); moves++; } }, buildings: v => (c) => { if (!stateOf(c.s)) return; for (const e of v) if (!isList(e.v)) setLevel(c.s, e.k, valueOf(number(e.v), c) || 0); else for (const x of e.v) if (!isList(x.v)) setLevel(c.s, x.k, valueOf(number(x.v), c) || 0, e.k); },
      transfer_state: v => { const id = who(v); return c => cede(id(c), landlord(c)); },
      transfer_state_to: v => { const t = toTag(v); return c => cede(c.s, t(c)); }, set_state_owner_to: v => EFFECTS.transfer_state_to(v), set_state_controller_to: v => EFFECTS.controller(v),
      set_state_owner: v => EFFECTS.transfer_state(v), set_state_controller: v => { const id = who(v); return (c) => { const at = id(c), old = stateOf(at) && holder(at); if (setHolder(at, landlord(c))) onAction('on_state_control_changed', landlord(c), old, [at]); }; },
      declare_war_on: v => { const t = toTag(get(v, 'target', '')); return c => startWar(landlord(c), t(c)); },
      white_peace: v => { const t = toTag(isList(v) ? get(v, 'tag', '') : v); return c => { if (atWar(landlord(c), t(c))) whitePeace(landlord(c), t(c)); }; },
      create_wargoal: v => {
        const t = toTag(get(v, 'target', '')), what = get(v, 'type', ''), n = number(get(v, 'expire', '0')), states = isList(get(v, 'generator')) ? words(get(v, 'generator')).map(who) : NONE;
        return (c) => { const days = valueOf(n, c) || 0; giveReason(landlord(c), t(c), what, states.map(s => s(c)).filter(id => stateOf(id)), days > 0 ? W.day + days : 0); };
      },
      remove_wargoal: v => { const t = toTag(isList(v) ? get(v, 'target', '') : v), what = isList(v) ? get(v, 'type', '') : ''; return c => dropReason(landlord(c), t(c), what && what !== 'all' ? what : undefined); },
      annex_country: v => { const t = toTag(get(v, 'target', '')); return (c) => { const by = landlord(c), x = t(c); if (x && rivalOf(x) === by) reunite(by, x); else annex(by, x); }; },
      puppet: v => { const t = toTag(isList(v) ? get(v, 'target', '') : v); return (c) => { const x = t(c), by = landlord(c); if (!x || x === by) return; for (const w of [...country(x).wars]) if (w === by || allied(by, w)) peace(x, w); if (country(x).fac && country(x).fac !== country(by).fac) leave(x); subdue(x, by, 'autonomy_puppet'); goHome(); looseEnds(); heed(); }; },
      set_autonomy: v => { const t = toTag(get(v, 'target', '')), a = get(v, 'autonomy_state', get(v, 'autonomous_state', '')); const ends = get(v, 'end_wars', 'yes') !== 'no', n = find(v, 'freedom_level') ? number(get(v, 'freedom_level')) : null;
        return (c) => {
          const x = t(c), by = landlord(c), free = a === 'autonomy_free';
          if (!x || x === by) return;
          if (ends && !free) for (const w of [...country(x).wars]) if (w === by || allied(by, w)) peace(x, w);
          subdue(x, free ? '' : by, a);
          if (n && !free) country(x).free = clamp(valueOf(n, c) || 0, 0, 1);
          if (ends && !free) { goHome(); looseEnds(); }
          heed();
        };
      },
      end_puppet: v => { const t = toTag(v); return (c) => { if (t(c)) setLord(t(c), ''); heed(); }; },
      release: (v, bound) => { const t = toTag(v); return (c) => { const n = t(c); if (!n || n === landlord(c)) return; const x = country(n); x.gone = 0; x.born = 1; touch(n); for (const id of [...ownedBy(landlord(c))]) if (stateOf(id).cores.includes(n) && !stateOf(id).cores.includes(landlord(c))) giveState(id, n); note('map', T('Bağımsız oldu: {0}', countryName(n))); if (warKnown) goHome(); if (bound !== true) onAction('on_release_as_free', n, landlord(c)); }; },
      release_puppet: v => { const t = toTag(v), go = EFFECTS.release(v, true), sub = EFFECTS.puppet(v); return (c) => { go(c); sub(c); if (t(c)) onAction('on_release_as_puppet', t(c), landlord(c)); }; },
      create_faction: v => { const name = isList(v) ? get(v, 'name', '') : v; return (c) => { found(landlord(c), text(name, c) || name); heed(); }; },
      create_faction_from_template: v => EFFECTS.create_faction(isList(v) ? get(v, 'name', get(v, 'template', '')) : v),
      add_to_faction: v => { const t = toTag(v); return (c) => { const x = here(c), n = t(c); if (!n) return; if (!x.fac) found(landlord(c), T('{0} İttifakı', countryName(landlord(c)))); if (country(n).fac === x.fac) return; join(n, x.fac); soon('on_offer_join_faction', W.fac[x.fac].lead, n); heed(); }; },
      remove_from_faction: v => { const t = toTag(v); return (c) => { if (t(c)) quit(t(c)); heed(); }; }, leave_faction: () => (c) => { quit(landlord(c)); heed(); },
      dismantle_faction: () => (c) => { const f = W.fac[here(c).fac]; if (f) for (const t of [...f.in]) quit(t); heed(); },
      start_civil_war: v => (c) => breakAway(landlord(c), v, c),
      release_autonomy: v => { const t = get(v, 'target', ''), go = EFFECTS.release(t, true), who2 = toTag(t), sub = EFFECTS.set_autonomy([{ k: 'target', op: '=', v: t }, { k: 'autonomy_state', op: '=', v: get(v, 'autonomy_state', 'autonomy_puppet') }, ...v.filter(e => ['freedom_level', 'end_wars'].includes(e.k))]); return (c) => { go(c); sub(c); if (who2(c)) onAction('on_release_as_puppet', who2(c), landlord(c)); }; },
      set_rule: v => (c) => { const x = here(c); x.rul = { ...x.rul }; for (const e of v) if (e.k && e.k !== 'desc') x.rul[e.k] = e.v === 'yes'; },
      clear_rule: v => (c) => { const x = here(c); for (const id of isList(v) ? v.map(e => e.k || e.v) : [v]) if (x.rul) delete x.rul[id]; },
      set_truce: v => { const t = toTag(get(v, 'target', '')), n = number(get(v, 'days', '180')); return (c) => { const x = t(c); if (x) here(c).v[`truce@${x}`] = W.day + (valueOf(n, c) || 0); }; },
      give_military_access: v => { const t = toTag(v); return (c) => { here(c).v[`access@${t(c)}`] = 1; }; },
      add_relation_modifier: v => { const t = toTag(get(v, 'target', '')), m = get(v, 'modifier', ''); return (c) => { const x = here(c); (x.rel || (x.rel = {}))[`${t(c)}|${m}`] = 1; }; },
      remove_relation_modifier: v => { const t = toTag(get(v, 'target', '')), m = get(v, 'modifier', ''); return (c) => { const { rel } = here(c); if (rel) delete rel[`${t(c)}|${m}`]; }; },
      add_to_tech_sharing_group: v => (c) => { const x = here(c); x.grp = [...new Set([...(x.grp || NONE), v])]; }, remove_from_tech_sharing_group: v => (c) => { const x = here(c); x.grp = (x.grp || NONE).filter(g => g !== v); },
      set_faction_leader: () => (c) => { const f = W.fac[here(c).fac], t = landlord(c); if (f && f.lead !== t) { const old = f.lead; f.lead = t; pacts++; onAction('on_assume_faction_leadership', t, old); } },
      set_faction_name: v => (c) => { const old = here(c).fac, name = text(v) || v; if (!old || old === name || W.fac[name]) return; W.fac[name] = W.fac[old]; delete W.fac[old]; for (const t of W.fac[name].in) country(t).fac = name; pacts++; },
      set_political_party: v => (c) => { here(c).pop[groupOf(get(v, 'ideology', ''))] = Number(get(v, 'popularity', '0')) || 0; },
      set_fuel: amount((x, n) => { if (fuelKnown && x === country(tag)) { const fu = tank(tag, 0.5); fu[0] = clamp(n / 40, 0, fu[3]); } }),
      launch_nuke: v => { const id = number(get(v, 'state', '0')); return (c) => { const at = valueOf(id, c); if (at && stateOf(at)) { const x = here(c); if (get(v, 'use_nuke') === 'yes') x.nuk = Math.max(0, (x.nuk || 0) - 1); atomBomb(landlord(c), at); } }; },
      add_nuclear_bombs: amount((x, n) => { x.nuk = Math.max(0, (x.nuk || 0) + n); }), set_nuclear_bombs: amount((x, n) => { x.nuk = Math.max(0, n); }),
      remove_targeted_decision: v => { const t = who(get(v, 'target', '')); return c => endDecision(`${get(v, 'decision', '')}@${t(c)}`, false, actor(c)); },
      set_capital_state: v => EFFECTS.set_capital(v),
      set_building_level: v => { const type = get(v, 'type', ''), n = number(get(v, 'level', '0')); return (c) => {
        const id = siteOf(v, c), s = id === null ? null : stateOf(id);
        if (s && !isList(type)) for (const p of (yards.get(type) || NOTHING).prov ? (find(v, 'province') ? placesOf(get(v, 'province'), s, type, c) : [siteFor(s, type)]) : ['']) setLevel(id, type, valueOf(n, c) || 0, p);
      }; },
      ...Object.fromEntries([['compliance', 'cmp'], ['resistance', 'rst']].flatMap(([k, at]) => [['add', 1], ['set', 0]].map(([how, more]) => [`${how}_${k}`, (v) => { const n = number(v); return (c) => { const s = typeof c.s === 'number' ? writeState(c.s) : null; if (s) s[at] = clamp((more ? s[at] || 0 : 0) + (valueOf(n, c) || 0), 0, 100); }; }]))),
      set_demilitarized_zone: v => (c) => { const s = typeof c.s === 'number' ? writeState(c.s) : null; if (s) { if (v === 'no') delete s.dmz; else s.dmz = 1; } },
      give_guarantee: v => { const t = toTag(v); return (c) => { const x = t(c); if (!x) return; here(c).v[`guarantee@${x}`] = 1; onAction('on_guarantee', landlord(c), x); }; },
      // Of the plans for the computer those count that name another country, see spite, and the size of the army.
      add_ai_strategy: v => { const kind = get(v, 'type', ''), id = get(v, 'id', get(v, 'tag', '')), n = number(get(v, 'value', '0')), front = frontPlan(v), to = isTag(id) || scopeKey(id) ? toTag(id) : null; return (c) => { front(c); const x = here(c), some = valueOf(n, c); if (some) x.ai = [...(x.ai || NONE), [`${kind}@${to ? to(c) : id}`, some]]; }; },
      diplomatic_relation: v => {
        const t = toTag(get(v, 'country', '')), what = { non_aggression_pact: 'pact', guarantee: 'guarantee' }[get(v, 'relation', '')], on = get(v, 'active', 'yes') !== 'no';
        return (c) => { const x = t(c); if (!what || !x) return; if (on) { here(c).v[`${what}@${x}`] = 1; if (what === 'guarantee') onAction('on_guarantee', landlord(c), x); } else { delete here(c).v[`${what}@${x}`]; if (what === 'pact') delete country(x).v[`pact@${landlord(c)}`]; } pacts++; };
      },
      add_opinion_modifier: v => { const t = toTag(get(v, 'target', '')), id = get(v, 'modifier', ''); const n = Number(get(parse(play.opinions[id] || ''), 'value', '0')); return (c) => { const o = here(c).op, x = t(c); const r = o[x] || (o[x] = { n: 0, by: [] }); r.n += n; r.by.push(id); }; },
      remove_opinion_modifier: v => { const t = toTag(get(v, 'target', '')), id = get(v, 'modifier', ''); const n = Number(get(parse(play.opinions[id] || ''), 'value', '0')); return (c) => { const r = here(c).op[t(c)]; if (r && r.by.includes(id)) { r.n -= n; r.by.splice(r.by.indexOf(id), 1); } }; },
      reverse_add_opinion_modifier: v => { const t = toTag(get(v, 'target', '')), id = get(v, 'modifier', ''); const f = c => effect({ k: 'add_opinion_modifier', op: '=', v: [{ k: 'target', op: '=', v: landlord(c) }, { k: 'modifier', op: '=', v: id }] }); return c => { const x = t(c); if (x) f(c)(into(c, x)); }; },
      complete_national_focus: v => (c) => { const id = isList(v) ? get(v, 'focus', '') : v, t = landlord(c), f = (t === tag || full) && groveOf(t).byId.get(id); if (f || t === tag) finish(f, 'done', t); else here(c).done[id] = W.day; },
      unlock_national_focus: v => (c) => { const t = landlord(c), f = (t === tag || full) && groveOf(t).byId.get(v); if (f) { ownMind(t).open[f.id] = 1; frontiers.delete(t); } },
      uncomplete_national_focus: v => (c) => {
        const t = landlord(c), { done } = country(t), m = mindOf(t), first = isList(v) ? get(v, 'focus', '') : v, { byId } = groveOf(t), todo = [byId.get(first)].filter(Boolean);
        if (first in done && isList(v) && get(v, 'refund_political_power') === 'yes' && byId.has(first)) country(t).pp += byId.get(first).cost * 7;
        delete done[first];
        // With the children goes what has none of its parents left.
        while (todo.length && isList(v) && get(v, 'uncomplete_children') === 'yes') for (const f of todo.pop().children) if (done[f.id] && !parentsDone(f, done, m)) { delete done[f.id]; todo.push(f); }
        if (m.focus && byId.has(m.focus.id) && !parentsDone(byId.get(m.focus.id), done, m)) m.focus = null;
        frontiers.delete(t);
      },
      mark_focus_tree_layout_dirty: () => c => findHidden(actor(c)), load_focus_tree: (v) => {
        const id = isList(v) ? get(v, 'tree', '') : v, from = isList(v) && get(v, 'copy_completed_from') ? toTag(get(v, 'copy_completed_from')) : null, keep = isList(v) && get(v, 'keep_completed') === 'yes';
        return c => loadTree(id, landlord(c), { keep, from: from ? from(c) : '' });
      },
      inherit_technology: v => { const t = toTag(v); return (c) => { const x = t(c); if (x) { Object.assign(here(c).tech, country(x).tech); touchTech(landlord(c)); } }; },
      unit_leader_event: v => fireLater(v), set_occupation_law_where_available: v => effect({ k: 'set_occupation_law', op: '=', v }),
      activate_decision: v => c => takeDecision(v, true, actor(c)), remove_decision: v => c => endDecision(v, false, actor(c)), activate_mission: v => c => startMission(v, actor(c)),
      remove_mission: v => c => { delete ownMind(actor(c)).mis[v]; touch(actor(c)); }, activate_targeted_decision: v => c => { const t = who(get(v, 'target', '')); takeDecision(`${get(v, 'decision', '')}@${t(c)}`, true, actor(c)); },
      unlock_decision: () => nothing, activate_decision_category: () => nothing, unlock_decision_category: () => nothing,
      add_days_remove: v => c => { const id = get(v, 'decision', ''), { dec } = mindOf(actor(c)); if (dec[id]) dec[id] += Number(get(v, 'days', '0')); },
      add_days_mission_timeout: v => c => { const id = get(v, 'mission', ''), { mis } = mindOf(actor(c)); if (mis[id]) mis[id] += Number(get(v, 'days', '0')); },
      add_dynamic_modifier: v => { const id = get(v, 'modifier', ''); return (c) => {
        const until = untilOf(v, c), s = typeof c.s === 'number' ? writeState(c.s) : null;
        if (play.dynamic[id] === undefined) problem(T('Dinamik değişken bulunamadı: {0}', id));
        if (!s) { here(c).dyn[id] = until; touch(landlord(c)); return; }
        s.dyn = { ...s.dyn, [id]: until };
        if (find(v, 'scope')) s.only = { ...s.only, [id]: toTag(get(v, 'scope'))(c) };
        if (restless(id)) stirring = true;
        changed(s);
      }; },
      force_update_dynamic_modifier: () => (c) => { touch(landlord(c)); unsum(); },
      remove_dynamic_modifier: v => (c) => {
        const id = isList(v) ? get(v, 'modifier', '') : v, s = typeof c.s === 'number' ? writeState(c.s) : null, about = s && isList(v) && find(v, 'scope') ? toTag(get(v, 'scope'))(c) : '';
        if (about && ((s.only || NOTHING)[id] || about) !== about) return;
        if (!s) { delete here(c).dyn[id]; touch(landlord(c)); } else if (s.dyn && id in s.dyn) { s.dyn = { ...s.dyn }; delete s.dyn[id]; if (s.only) { s.only = { ...s.only }; delete s.only[id]; } changed(s); }
      },
      save_event_target_as: v => (c) => { (c.o.tg || (c.o.tg = {}))[v] = c.s; }, save_global_event_target_as: v => (c) => { W.tgt[v] = c.s; }, clear_global_event_target: v => () => { delete W.tgt[v]; },
      set_major: v => (c) => { here(c).v.major = v === 'yes' ? 1 : 0; },
      clear_variable: v => { const at = place(v); return (c) => { const x = at.write(c); delete x[at.key]; delete x[`${at.key}^`]; }; },
      round_variable: v => { const at = place(v); return (c) => { const x = at.write(c); x[at.key] = Math.round(x[at.key] || 0); }; }, round_temp_variable: v => (c) => { c.t[v] = Math.round(c.t[v] || 0); },
      clamp_variable: v => { const at = place(get(v, 'var', '')), lo = number(get(v, 'min', '-2147483')), hi = number(get(v, 'max', '2147483')); return (c) => { const least = valueOf(lo, c), most = valueOf(hi, c), x = at.write(c); x[at.key] = clamp(x[at.key] || 0, least, most); }; },
      clamp_temp_variable: v => { const n = get(v, 'var', ''), lo = number(get(v, 'min', '-2147483')), hi = number(get(v, 'max', '2147483')); return (c) => { c.t[n] = clamp(c.t[n] || 0, valueOf(lo, c), valueOf(hi, c)); }; },
      randomize_variable: v => { const at = place(get(v, 'var', '')), lo = Number(get(v, 'min', '0')), hi = Number(get(v, 'max', '1')); return (c) => { at.write(c)[at.key] = lo + random() * (hi - lo); }; },
      for_each_loop: v => loop(v), for_each_scope_loop: v => loop(v, true),
      for_loop_effect: v => {
        const [from, to, by] = [['start', '0'], ['end', '0'], ['add', '1']].map(([k, or]) => number(get(v, k, or))), value = get(v, 'value', 'v'), stop = get(v, 'break', 'break'), test = COMPARE[get(v, 'compare', 'less_than')] || COMPARE['<'], run = effects(without(v, ...LOOP_KEYS));
        return (c) => { const end = valueOf(to, c), step = valueOf(by, c) || 1; let n = 0; for (let i = valueOf(from, c); test(i, end) && n < 1000; i += step, n++) { c.t[value] = i; run(c); if (c.t[stop]) { delete c.t[stop]; break; } } };
      },
      while_loop_effect: v => { const when = conditions(get(v, 'limit', [])), run = effects(without(v, 'limit')), stop = get(v, 'break', 'break'); return (c) => { for (let n = 0; n < 1000 && when(c) === true; n++) { run(c); if (c.t[stop]) { delete c.t[stop]; break; } } }; },
      random_scope_in_array: v => { const at = place(get(v, 'array', '')), when = conditions(get(v, 'limit', [])), run = effects(without(v, 'array', 'limit', 'break')); return (c) => { const list = items(at, c).map(s => into(c, s)).filter(x => when(x) !== false); if (list.length) run(list[Math.floor(random() * list.length)]); }; },
      meta_effect: v => c => nested(() => effects(meta(v, c))(c)),
      set_temp_variable: setVariable(VARIABLE.set, true), add_to_temp_variable: setVariable(VARIABLE.add_to, true), subtract_from_temp_variable: setVariable(VARIABLE.subtract_from, true),
      multiply_temp_variable: setVariable(VARIABLE.multiply, true), divide_temp_variable: setVariable(VARIABLE.divide, true),
    };
    for (const k of ['set', 'add_to', 'subtract_from', 'multiply', 'divide', 'modulo']) EFFECTS[`${k}_variable`] = setVariable(VARIABLE[k], false);
    for (const [k, change] of Object.entries(LIST_EFFECTS)) { EFFECTS[`${k}_array`] = listEffect(false, change); EFFECTS[`${k}_temp_array`] = listEffect(true, change); }

    /* ----- more commands */
    // A time in any of its units: { days = 10 months = 2 }
    const DAYS_IN = { hours: 1 / 24, days: 1, weeks: 7, months: 30, years: 365 };
    const spanOf = (v, usual = 0) => { const list = (isList(v) ? v : NONE).filter(e => DAYS_IN[e.k]).map(e => [number(e.v), DAYS_IN[e.k]]); return list.length ? c => list.reduce((n, [x, by]) => n + (valueOf(x, c) || 0) * by, 0) : () => usual; };
    const putInto = (name, temp, end = '') => { const at = place(name); return (c, x) => { (temp ? c.t : at.write(c))[at.key + end] = x; }; };
    const drawn = (v) => {
      const lo = number(get(v, 'min', '0')), hi = number(get(v, 'max', '1')), whole = get(v, 'integer') === 'yes', twice = get(v, 'distribution') === 'binomial';
      return (c) => { const a = valueOf(lo, c) || 0, b = valueOf(hi, c) ?? 1, x = a + (twice ? (random() + random()) / 2 : random()) * (b - a); return whole ? Math.floor(x) : x; };
    };
    const drawInto = (temp) => (v) => { const roll = drawn(isList(v) ? v : NONE), put = putInto(isList(v) ? get(v, 'var', '') : v, temp); return (c) => { put(c, roll(c)); }; };
    const farthest = (sign) => (v) => {
      const at = place(get(v, 'array', '')), value = get(v, 'value', 'v'), index = get(v, 'index', 'i');
      return (c) => { const list = items(at, c); let best = -1; for (let i = 0; i < list.length; i++) if (best < 0 || (Number(list[i]) || 0) * sign > (Number(list[best]) || 0) * sign) best = i; c.t[value] = best < 0 ? 0 : list[best]; c.t[index] = Math.max(0, best); };
    };
    /* The files that rank countries: { id: [{ who: the countries looked at, root, fits: conditions, score }] }. FROM is the one that is looked at. */
    const scorerOf = once((id) => {
      const body = (play.scorers || NOTHING)[id];
      if (body === undefined) return null;
      return get(parse(body), 'targets', NONE).filter(e => isList(e.v)).map(e => ({ who: wantedIn(e.v), root: conditions(get(e.v, 'target_root_trigger', NONE)), fits: conditions(get(e.v, 'target_trigger', NONE)), score: weight(get(e.v, 'score', NONE), 0) }));
    });
    function ranked(id, c) {
      const list = scorerOf(id), out = new Map(), me = landlord(c);
      if (!list) { problem(T('Böyle bir puanlama yok: {0}', id)); return []; }
      for (const g of list) {
        if (g.root(self(me)) === false) continue;
        for (const t of g.who ? g.who(self(me)) : everyCountry()) { const x = new Ctx(me, me, t, null); if (t !== me && g.fits(x) !== false) out.set(t, (out.get(t) || 0) + (g.score(x) || 0)); }
      }
      return [...out].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1));
    }
    // Whom a decision or a scorer is about: `targets = { ... }` or `target_array = GER.core_states`. Null: it does not say.
    function wantedIn(ast) {
      const named = find(ast, 'targets') ? words(get(ast, 'targets')).filter(x => x !== '').map(scoped) : null, list = find(ast, 'target_array') ? place(get(ast, 'target_array')) : null;
      if (!named && !list) return null;
      return (c) => { const out = new Set(); for (const x of named || NONE) { const s = valueOf(x, c); if (s) out.add(s); } for (const x of list ? items(list, c) : NONE) out.add(x); return [...out].filter(x => typeof x === 'number' || typeof x === 'string'); };
    }
    // Who follows when the leader of a party is gone: the next of its people who could.
    function nextLeader(t, group, gone) {
      const c = country(t);
      delete c.leads[group];
      for (const id of Object.keys(c.men)) {
        if (!c.men[id] || id === gone || personOf(t, id).ex) continue;
        const role = all(parse(play.characters[id] || ''), 'country_leader').find(r => groupOf(get(r.v, 'ideology', '')) === group);
        if (role) { c.leads[group] = leaderFrom(id, role.v); break; }
      }
      touch(t);
    }
    const deposed = (v, out) => (c) => {
      const t = landlord(c), group = isList(v) || v === 'yes' || !v ? country(t).gov : groupOf(v), l = country(t).leads[group];
      if (l && l.id && out) { delete country(t).men[l.id]; }
      if (l && l.id) writePerson(t, l.id).ex = 1;
      nextLeader(t, group, l && l.id);
    };
    const leadsOf = (v, c) => { const x = here(c), g = isList(v) && find(v, 'ideology') ? groupOf(get(v, 'ideology')) : x.gov; return [x, g, x.leads[g]]; };
    const relead = (v, key, read) => (c) => { const [x, g, l] = leadsOf(v, c); if (l) { x.leads[g] = { ...l, [key]: read(isList(v) ? get(v, key === 'pic' ? 'portrait' : key, '') : v) }; touch(landlord(c)); } };
    const said = (x) => text(x) || x;
    const swapTraits = (v) => (c) => { const p = partOf(c.s, 'man'), [x, g, l] = leadsOf(v, c); if (p) { takeTrait(c.s.slice(4, 7), p, get(v, 'remove', '')); giveTrait(c.s.slice(4, 7), p, get(v, 'add', '')); } else if (l) { x.leads[g] = { ...l, traits: [...(l.traits || NONE).filter(k => k !== get(v, 'remove')), get(v, 'add', '')].filter(Boolean) }; touch(landlord(c)); } };
    // Somebody goes over to another country, with everything they are there.
    function moveMan(from, id, to) {
      if (!to || from === to) return;
      const a = country(from), b = country(to);
      for (const i of rolesOf(a, id)) dropIdea(from, i.id);
      b.men[id] = 1; delete a.men[id];
      if (a.chr && a.chr[id]) { (b.chr || (b.chr = {}))[id] = a.chr[id]; delete a.chr[id]; }
      if (a.gen[id]) { b.gen[id] = { ...a.gen[id], at: '' }; delete a.gen[id]; leads.clear(); }
      for (const k in a.roles) if (a.roles[k] && a.roles[k][0] === id) { b.roles[k] = a.roles[k]; delete a.roles[k]; }
      for (const g in a.leads) if (a.leads[g].id === id) nextLeader(from, g, id);
      held.clear(); touch(from); touch(to);
    }
    // More freedom for a dependency: who has enough of it for the next step takes it.
    function freer(t, n) {
      const c = country(t);
      if (!c.lord) return;
      c.free = clamp(freeNow(c) + n, 0, 1);
      const [next, at] = nextFreedom(c), lord = c.lord;
      if (c.free + 1e-9 < at) return;
      const now = c.free;
      setLord(t, at >= 1 || next === 'autonomy_free' ? '' : lord, next);
      if (c.lord) c.free = now;
      note('map', c.lord ? T('{0} daha özgür: {1}', countryName(t), text(next) || next) : T('Bağımsız oldu: {0}', countryName(t)));
      heed();
    }
    // A dependency from now on: its overlord sees to it that the same people rule.
    function subdue(t, lord, aut) {
      const fresh = lord && country(t).lord !== lord;
      setLord(t, lord, aut);
      if (fresh && country(lord).gov && country(t).gov !== country(lord).gov) setRuler(t, country(lord).gov, true);
    }
    // Which reason for war: the kind, the states it is about, until when it holds.
    function giveReason(t, x, type = '', states = NONE, until = 0) {
      const c = country(t);
      if (!x || x === t) return;
      const had = c.v[`wargoal@${x}`];
      c.v[`wargoal@${x}`] = 1;
      // A plain reason, of no kind and without an end, is written down only beside another one.
      const all = (c.wg || NOTHING)[x] || (had ? [{ t: '', g: [], u: 0 }] : NONE), old = all.find(g => g.t === type), list = all.filter(g => g !== old);
      if (old) until = old.u && until ? Math.max(old.u, until) : 0;  // the longer one counts
      if (type || until || states.length || list.length) { c.wg = { ...c.wg, [x]: [...list, { t: type, g: [...new Set([...(old ? old.g : NONE), ...states])], u: until }] }; if (until) W.due = Math.min(W.due, until); }
      onAction('on_generate_wargoal', t, x);
    }
    function dropReason(t, x, type) {  // type undefined: all of them
      const c = country(t), left = type !== undefined ? ((c.wg || NOTHING)[x] || NONE).filter(g => g.t !== type) : NONE;
      if (c.wg) { c.wg = { ...c.wg, [x]: left }; if (!left.length) delete c.wg[x]; if (!Object.keys(c.wg).length) delete c.wg; }
      if (!left.length) delete c.v[`wargoal@${x}`];
    }
    // Comes into a war that goes on already, at the side of a friend.
    function enterWar(t, ally, foe, single) {
      const list = single || !ally ? [foe] : [...new Set([foe, ...country(ally).wars])];
      for (const x of list.filter(Boolean)) {
        if (x === t || atWar(t, x) || !ownedBy(x).length) continue;
        war(t, x); country(t).agg[x] = 1;
        if (warKnown) for (const y of [t, x]) { country(y).at0 = W.day; if (y !== tag) raise(y); else muster(); }
        onAction('on_war_relation_added', t, x);
      }
      heed();
    }
    const shareIn = (v, key, c) => clamp(valueOf(number(get(v, `${key}_ratio`, get(v, 'size', '0'))), c) || 0, 0, 1);
    function handArmy(from, to, part) {
      if (!warKnown || part <= 0) return;
      raise(from); raise(to);
      let owed = 0;
      for (const id of Object.keys(country(from).arm)) {
        owed += ownSize(from, country(from).arm[id]) * part;
        const n = Math.floor(owed + 0.5), a = country(from).arm[id];
        if (!n) continue;
        owed -= n;
        const { o, h } = a, d = split(from, id, n, true);
        strike(from, d);
        for (const k in d) if (!country(to).tpl[k]) { const own = country(from).tpl[k] || (bodyOf(to, k) ? null : bodyOf(from, k)); if (own) country(to).tpl[k] = own; }
        if (to === tag) for (const k in d) country(tag).div[k] = (country(tag).div[k] || 0) + d[k];
        const at = Number(id), home = holder(at) === to || friends(to, holder(at)) ? at : chief(to);
        if (home) post(to, home, d, o, h);
      }
    }
    // Ships and planes: those in stock one by one, the counted ones as a share.
    function handFleet(from, to, part, k) {
      if (part <= 0) return;
      const a = country(from), b = country(to), sea = k === 'navy', old = sea ? navyOf(from) : wingOf(from), whole = sea ? navyOf(to) : wingOf(to);
      if (from === tag || to === tag) for (const id of from === tag ? Object.keys(a.stock) : NONE) { const g = gearOf(id); if (g && (sea ? g.kind === 'nav' : isPlane(g.base || id))) { const n = takeStock(a, id, Math.round(a.stock[id] * part)); if (n && to === tag) putStock(b, id, n); } }
      const own = from === tag ? a[k] : old;
      if (own) a[k] = own.map(n => round2(n * (1 - part)));
      if (to !== tag) b[k] = whole.map((n, i) => round2(n + old[i] * part)); else if (from !== tag) b[k] = (b[k] || [0, 0, 0]).map((n, i) => round2(n + old[i] * part));
      fewer();
    }
    /* Border wars: W.bw = [{ a, d: { s: state, t: who holds it, w, l, c: events, m: combat modifier }, on: day, least, keep }] */
    const borderSide = (v, c) => { const s = who(get(v, 'state', '0'))(c), h = stateOf(s) ? holder(s) : '', lord = h && get(v, 'overlord_fights') !== 'no' ? country(h).lord : ''; return { s, t: lord || h, w: get(v, 'on_win', ''), l: get(v, 'on_lose', ''), c: get(v, 'on_cancel', ''), m: Number(get(v, 'modifier', '0')) || 0 }; };
    const strengthAt = (x) => { const own = (id) => (postedAt(id).filter(([t]) => t === x.t || friends(t, x.t)).reduce((n, [t, a]) => n + Object.keys(a.d).reduce((m, k) => m + mightOf(t, k).a * a.d[k], 0) * a.o, 0)); return (1 + own(x.s) + (nearTo.get(x.s) || NONE).reduce((n, id) => n + own(id) * 0.4, 0)) * Math.max(0.1, 1 + x.m); };
    const sameBorder = (b, a, d) => (b.a.s === a && b.d.s === d) || (b.a.s === d && b.d.s === a);
    function endBorderWar(b, how) {  // how: 'a' the attacker wins, 'd' the defender, '' it is called off
      W.bw = W.bw.filter(x => x !== b);
      const run = (x, id) => { if (id) fire({ id, to: x.t, from: x === b.a ? b.d.t : b.a.t }); };
      if (!how) { run(b.a, b.a.c); run(b.d, b.d.c); return; }
      const win = b[how], lose = b[how === 'a' ? 'd' : 'a'];
      note(near(win.t) || near(lose.t) ? 'war' : 'world', T('Sınır çatışmasını kazandı: {0}', countryName(win.t)));
      if (b.keep) cede(lose.s, win.t);
      run(win, win.w); run(lose, lose.l);
      onAction('on_border_war_lost', lose.s, win.s);
    }
    function borderWarDay() {
      for (const b of [...W.bw]) {
        if (atWar(b.a.t, b.d.t) || !stateOf(b.a.s) || !stateOf(b.d.s) || holder(b.a.s) === holder(b.d.s)) { endBorderWar(b, ''); continue; }
        if (W.day - b.on < b.least) continue;
        const a = strengthAt(b.a), d = strengthAt(b.d) * 1.15;
        if (luck() < 0.25) endBorderWar(b, luck() < a / (a + d) ? 'a' : 'd');
      }
    }
    const borderNamed = (v) => { const at = (k) => { const x = get(v, k); return who(isList(x) ? get(x, 'state', '0') : x || '0'); }, a = at('attacker'), d = at('defender'); return c => (W.bw || NONE).find(b => sameBorder(b, a(c), d(c))); };
    // A person made by a script: they are kept with the country, what they serve as as text.
    function makeMan(t, v) {
      const id = get(v, 'token_base', '') || `made_${W.day}_${(W.made = (W.made || 0) + 1)}`, name = get(v, 'name', ''), x = country(t);
      x.men[id] = 1;
      writePerson(t, id).n = said(name) || personName(id);
      for (const e of all(v, 'advisor')) { const token = `${id}_${get(e.v, 'idea_token', get(e.v, 'slot', ''))}`; x.roles[token] = [id, e.v.filter(y => y.k !== 'idea_token').map(source).join(' ')]; }
      for (const e of all(v, 'country_leader')) x.leads[groupOf(get(e.v, 'ideology', ''))] = { ...leaderFrom(id, e.v), name: writePerson(t, id).n };
      for (const role of Object.keys(ROLES)) for (const e of all(v, role)) x.gen[id] = { ...commander(ROLES[role], e.v), n: writePerson(t, id).n };
      held.clear(); leads.clear(); touch(t);
    }
    function newDynamic(from) {
      const root = homeTag(from);
      for (let n = 1; n < 100; n++) {
        const t = `D${String(n).padStart(2, '0')}`;
        if (nations.has(t) || peek(t)) continue;
        enroll(t, from);
        const old = country(from), copy = (x) => JSON.parse(JSON.stringify(x));
        W.c[t] = { ...blank(t), was: root, born: 1, gov: old.gov, pop: { ...old.pop }, tech: { ...old.tech }, tpl: copy(old.tpl), leads: copy(old.leads), cap: 0, wing: [0, 0, 0], navy: [0, 0, 0] };
        for (const id in old.ideas) if ((ideaOf(id) || NOTHING).law) W.c[t].ideas[id] = 0;
        return t;
      }
      return '';
    }
    const skillPoint = (k) => (v) => { const n = number(v); return toPerson(NONE, (t, id, c) => { const p = writePerson(t, id); p.sk = { ...p.sk, [k]: (p.sk ? p.sk[k] || 0 : 0) + (valueOf(n, c) || 0) }; leads.clear(); }); };
    const trucks = (v) => get(v, 'type') === 'train' ? 'train_equipment' : 'motorized_equipment';
    // Strikes the divisions in a place: organization and strength go down.
    function wound(c, v) {
      const at = find(v, 'state') ? [who(get(v, 'state'))(c)] : find(v, 'province') ? [stateWith(get(v, 'province'))] : find(v, 'region') ? ((play.places || NOTHING).region || NOTHING)[valueOf(number(get(v, 'region')), c)] || NONE : typeof c.s === 'number' ? [c.s] : heldBy(landlord(c));
      const both = valueOf(number(get(v, 'damage', '0')), c) || 0, org = find(v, 'org_damage') ? valueOf(number(get(v, 'org_damage')), c) || 0 : both, str = find(v, 'str_damage') ? valueOf(number(get(v, 'str_damage')), c) || 0 : both, fits = conditions(get(v, 'limit', NONE)), name = get(v, 'template');
      if (!warKnown || get(v, 'army') === 'no') return;
      for (const id of at) for (const [t, a] of [...postedAt(id)]) {
        if (fits(into(c, t)) === false || (name && !a.d[name])) continue;
        const part = name ? a.d[name] / Math.max(1, sizeOf(a)) : 1;
        a.o = round2(clamp(a.o - org * part, 0, 1)); a.h = round2(clamp(a.h - str * part, 0.05, 1));
      }
    }
    Object.assign(EFFECTS, {
      set_variable_to_random: drawInto(false), set_temp_variable_to_random: drawInto(true), randomize_temp_variable: drawInto(true), randomize_variable: drawInto(false), modulo_temp_variable: setVariable(VARIABLE.modulo, true),
      find_highest_in_array: farthest(1), find_lowest_in_array: farthest(-1), clear_global_event_targets: () => () => { W.tgt = {}; },
      ...Object.fromEntries([['', false], ['_temp', true]].flatMap(([end, temp]) => [
        [`get_highest_scored_country${end}`, (v) => { const id = get(v, 'scorer', ''), put = putInto(get(v, 'var', 'highest_scored_country'), temp); return (c) => { const best = ranked(id, c)[0]; put(c, best ? best[0] : 0); }; }],
        [`get_sorted_scored_countries${end}`, (v) => { const id = get(v, 'scorer', ''), a = putInto(get(v, 'array', 'sorted_country_list'), temp, '^'), b = putInto(get(v, 'scores', 'country_list_scores'), temp, '^'); return (c) => { const list = ranked(id, c); a(c, list.map(x => x[0])); b(c, list.map(x => x[1])); }; }],
        [`get_supply_vehicles${end}`, (v) => { const put = putInto(get(v, 'var', ''), temp); return (c) => { put(c, get(v, 'need') === 'yes' ? 0 : inStock(here(c), trucks(v))); }; }],
      ])),
      every_collection_element: v => { const from = get(v, 'input', get(v, 'collection', 'game:scope')), list = collection(from), when = conditions(get(v, 'limit', NONE)), run = effects(without(v, 'input', 'collection', 'limit', 'tooltip')); return (c) => { for (const s of list(c) || NONE) { const x = into(c, s); if (when(x) !== false) run(x); } }; },
      party_leader: v => { const when = conditions(get(v, 'limit', NONE)), run = effects(without(v, 'limit', 'tooltip')); return (c) => { const t = landlord(c), x = country(t); for (const g in x.leads) { const { id } = x.leads[g]; if (!id) continue; const y = into(c, thing('man', t, id)); if (when(y) !== false) { run(y); return; } } }; },
      // leaders
      kill_ideology_leader: v => deposed(v, false), retire_ideology_leader: v => deposed(v, true), retire_country_leader: () => deposed('yes', true), kill_country_leader: () => deposed('yes', true),
      set_country_leader_name: v => relead(v, 'name', said), set_country_leader_description: v => relead(v, 'desc', said), set_country_leader_portrait: v => relead(v, 'pic', x => x), swap_country_leader_traits: swapTraits, swap_ruler_traits: swapTraits,
      set_portraits: v => toPerson(v, (t, id) => { const set = get(v, 'civilian', get(v, 'army', NONE)), pic = get(set, 'large', ''), x = country(t); for (const g in x.leads) if (x.leads[g].id === id && pic) x.leads[g] = { ...x.leads[g], pic }; touch(t); }),
      remove_country_leader_role: v => toPerson(v, (t, id) => { const x = country(t), g = groupOf(get(v, 'ideology', '')); writePerson(t, id).ex = 1; for (const k of Object.keys(x.leads)) if (x.leads[k].id === id && (!g || k === g)) nextLeader(t, k, id); }),
      set_nationality: v => { const to = tagUnder(v, 'target_country'); return toPerson(isList(v) ? v : NONE, (t, id, c) => moveMan(t, id, to(c))); },
      set_can_be_fired_in_advisor_role: v => toPerson(v, (t, id) => { const x = country(t); for (const i of rolesOf(x, id, get(v, 'slot', ''))) x.firm = { ...x.firm, [i.id]: get(v, 'value') === 'no' ? 1 : 0 }; }),
      promote_leader: () => toPerson(NONE, (t, id) => { const g = country(t).gen[id]; if (g && g.k === 'land') { g.m = 1; leads.clear(); } }), demote_leader: () => toPerson(NONE, (t, id) => { const g = country(t).gen[id]; if (g) { g.m = 0; if (g.at === '*' && g.k === 'land') g.at = ''; leads.clear(); } }),
      remove_unit_leader: v => (c) => { const p = partOf(c.s, 'man'), t = landlord(c); delete country(t).gen[p || v]; leads.clear(); }, remove_unit_leader_role: v => toPerson(isList(v) ? v : NONE, (t, id) => { delete country(t).gen[id]; leads.clear(); }),
      set_leader_name: v => toPerson(NONE, (t, id) => { writePerson(t, id).n = said(v); const g = country(t).gen[id]; if (g) g.n = said(v); }), set_leader_description: () => nothing, set_leader_portrait: () => nothing,
      ...Object.fromEntries(['attack', 'defense', 'planning', 'logistics', 'maneuver', 'coordination'].map(k => [`add_${k}`, skillPoint(k)])), add_max_trait: skillPoint('traits'),
      generate_character: v => c => makeMan(landlord(c), v),
      // countries
      add_cic: amount((x, n) => { x.cic = Math.max(0, round2((x.cic || 0) + n)); }), remove_ideas_with_trait: v => (c) => { const t = landlord(c); for (const id of Object.keys(country(t).ideas)) if (((ideaOf(id) || NOTHING).traits || NONE).includes(v)) dropIdea(t, id); },
      add_autonomy_ratio: v => { const n = amountIn2(v); return c => freer(landlord(c), n(c)); }, add_autonomy_score: v => { const n = amountIn2(v); return c => freer(landlord(c), n(c) / FREEDOM_POINTS); },
      add_contested_owner: v => contest(v, true), remove_contested_owner: v => contest(v, false),
      add_to_war: v => { const [ally, foe] = ['targeted_alliance', 'enemy'].map(k => toTag(get(v, k, ''))); return c => enterWar(landlord(c), ally(c), foe(c), get(v, 'single_target_only') === 'yes'); },
      start_peace_conference: v => { const t = tagUnder(v, 'tag'), part = number(get(v, 'score_factor', '1')); return (c) => {
        const me = landlord(c), x = t(c);
        if (!atWar(me, x) || W.deal) return;
        if (valueOf(part, c) === 0) { whitePeace(me, x); return; }
        const lose = [x, ...Object.keys(W.c).filter(y => W.c[y].lord === x && atWar(y, me))], win = [me, ...Object.keys(W.c).filter(y => y !== me && !country(y).out && allied(me, y) && atWar(y, x))];
        country(x).out = 1; pacts++;
        conference(win, lose);
      }; },
      become_exiled_in: v => { const t = tagUnder(v, 'target'), n = isList(v) && find(v, 'legitimacy') ? number(get(v, 'legitimacy')) : null; return (c) => { const x = here(c); x.host = t(c) || ''; if (n !== null) x.leg = clamp(valueOf(n, c) || 0, 0, 100); if (x.host) onAction('on_government_exiled', landlord(c), x.host); }; },
      end_exile: () => (c) => { const x = here(c), { host } = x; if (host) { delete x.host; onAction('on_exile_government_reinstated', landlord(c), host); } },
      create_dynamic_country: v => { const a = tagUnder(v, 'copy_tag', 'original_tag'), run = effects(without(v, 'original_tag', 'copy_tag')); return (c) => { const t = a(c) && newDynamic(a(c)); if (t) run(into(c, t)); }; },
      release_on_controlled: v => { const t = tagUnder(v, 'target'); return c => releaseOn(landlord(c), t(c), true); }, release_puppet_on_controlled: v => { const t = tagUnder(v, 'target'); return c => releaseOn(landlord(c), t(c), true); },
      give_market_access: v => { const t = toTag(v); return (c) => { const x = t(c); if (x) { here(c).v[`market@${x}`] = 1; country(x).v[`market@${landlord(c)}`] = 1; } }; },
      send_equipment_fraction: v => { const t = toTag(get(v, 'target', '')), n = number(get(v, 'value', '0')); return (c) => { const x = here(c), to = t(c), part = clamp(valueOf(n, c) || 0, 0, 1); if (to) for (const id of Object.keys(x.stock)) { const some = takeStock(x, id, Math.floor(x.stock[id] * part)); if (some) putStock(country(to), id, some); } }; },
      set_equipment_fraction: v => { const n = number(v); return (c) => { const x = here(c); for (const id of Object.keys(x.stock)) x.stock[id] = Math.max(0, Math.round(x.stock[id] * (valueOf(n, c) ?? 1))); }; },
      reduce_focus_completion_cost: v => { const n = number(get(v, 'cost', '0')), list = all(v, 'focus').flatMap(e => words(e.v)); return (c) => { const t = landlord(c), m = ownMind(t); m.cut = { ...m.cut }; for (const id of list) m.cut[id] = (m.cut[id] || 0) + (valueOf(n, c) || 0); if (m.focus && m.cut[m.focus.id]) m.focus.need = daysFor(groveOf(t).byId.get(m.focus.id) || { cost: 0, days: m.focus.need, id: '' }, t); }; },
      remove_decision_on_cooldown: v => c => { delete ownMind(actor(c)).wait[v]; }, set_grand_doctrine: v => learnDoctrine(v), set_sub_doctrine: v => learnDoctrine(isList(v) ? get(v, 'sub_doctrine', '') : v), unlock_subunit: v => (c) => { const x = here(c); x.units = { ...x.units, [v]: 1 }; }, unlock_tactic: v => (c) => { const x = here(c); x.tac = { ...x.tac, [v]: 1 }; }, add_tactic: v => EFFECTS.unlock_tactic(v),
      // armies and fleets
      teleport_armies: v => { const to = find(v, 'to_state') ? who(get(v, 'to_state')) : find(v, 'to_province') ? () => stateWith(get(v, 'to_province')) : null, list = find(v, 'to_state_array') ? place(get(v, 'to_state_array')) : null, fits = conditions(get(v, 'limit', NONE)); return (c) => {
        if (!warKnown || typeof c.s !== 'number') return;
        for (const [t] of [...postedAt(c.s)]) { if (fits(into(c, t)) === false) continue; const from = list ? items(list, c) : NONE, at = to ? to(c) : from.length ? from[Math.floor(random() * from.length)] : chief(t), a = country(t).arm[c.s]; if (!at || at === c.s || !a) continue; dropStack(t, c.s); post(t, at, a.d, a.o, a.h, a.g); }
        goHome();
      }; },
      transfer_navy: v => { const t = tagUnder(v, 'target'); return (c) => { const x = t(c); if (x) handFleet(landlord(c), x, 1, 'navy'); }; },
      transfer_ship: v => { const t = toTag(get(v, 'target', '')), kind = get(v, 'type', ''); return (c) => { const x = here(c), to = t(c); if (!to) return; const id = Object.keys(x.stock).find(k => { const g = gearOf(k); return g && g.kind === 'nav' && x.stock[k] > 0 && (isA(k, kind) || shipKind(g.base || k) === kind); }); if (id) { takeStock(x, id, 1); putStock(country(to), id, 1); } else sail2(landlord(c), to, kind); fewer(); }; },
      create_ship: v => { const id = get(v, 'type', ''), n = number(get(v, 'amount', '1')), name = get(v, 'equipment_variant', ''); return (c) => { const x = here(c), some = Math.max(1, Math.round(valueOf(n, c) || 1)), own = `${id}#${name}`; if (landlord(c) === tag) putStock(x, x.own[own] ? own : id, some); else { const t = landlord(c), k = Math.min(3, shipSort(id)) - 1; x.navy = navyOf(t).map((y, i) => round2(y + (i === k ? some * SHIP_SIZE[k] : 0))); } fewer(); }; },
      destroy_ships: v => { const kind = get(v, 'type', ''), n = get(v, 'count', '1'); return (c) => { const x = here(c); let left = n === 'all' ? Infinity : valueOf(number(n), c) || 0; for (const id of Object.keys(x.stock)) { const g = gearOf(id); if (left > 0 && g && g.kind === 'nav' && (isA(id, kind) || shipKind(g.base || id) === kind)) left -= takeStock(x, id, Math.min(left, x.stock[id])); } if (left > 0 && landlord(c) !== tag) { const k = Math.min(3, shipSort(kind)) - 1; x.navy = navyOf(landlord(c)).map((y, i) => (i === k ? Math.max(0, round2(y - left * SHIP_SIZE[k])) : y)); } fewer(); }; },
      transfer_units_fraction: v => { const t = toTag(get(v, 'target', '')); return (c) => {
        const from = landlord(c), to = t(c);
        if (!to || to === from) return;
        handArmy(from, to, shareIn(v, 'army', c)); handFleet(from, to, shareIn(v, 'navy', c), 'navy'); handFleet(from, to, shareIn(v, 'air', c), 'wing');
        const part = shareIn(v, 'stockpile', c), x = country(from);
        for (const id of Object.keys(x.stock)) { const g = gearOf(id); if (g && g.kind !== 'nav' && !isPlane(g.base || id)) { const some = takeStock(x, id, Math.floor(x.stock[id] * part)); if (some) putStock(country(to), id, some); } }
      }; },
      damage_units: v => c => wound(c, v), supply_units: () => nothing,
      add_units_to_division_template: v => (c) => { const x = here(c), name = get(v, 'template_name', ''), old = x.tpl[name]; if (!old) { problem(T('Tümen şablonu bulunamadı: {0}', name)); return; } const more = (list, from) => { const out = { ...from }; for (const e of list) if (e.k) out[e.k] = (out[e.k] || 0) + 1; return out; }; x.tpl[name] = { ...old, r: more(get(v, 'regiments', NONE), old.r), s: more([...get(v, 'support', NONE), ...get(v, 'regimental_support', NONE)], old.s) }; mights.clear(); },
      start_border_war: v => (c) => { const a = borderSide(get(v, 'attacker', NONE), c), d = borderSide(get(v, 'defender', NONE), c); if (!a.t || !d.t || a.t === d.t || atWar(a.t, d.t)) return; W.bw = [...(W.bw || NONE).filter(b => !sameBorder(b, a.s, d.s)), { a, d, on: W.day, least: Number(get(v, 'minimum_duration_in_days', '14')) || 14, keep: get(v, 'change_state_after_war') !== 'no' }]; note(near(a.t) || near(d.t) ? 'war' : 'world', T('Sınır çatışması: {0} - {1}', countryName(a.t), countryName(d.t))); },
      cancel_border_war: v => { const to = borderNamed(v); return (c) => { const b = to(c); if (b) endBorderWar(b, ''); }; }, finalize_border_war: v => { const to = borderNamed(v); return (c) => { const b = to(c), won = (k) => { const x = get(v, k); return (isList(x) && get(x, 'win') === 'yes') || get(v, `${k}_win`) === 'yes'; }; if (b) endBorderWar(b, won('attacker') ? 'a' : won('defender') ? 'd' : ''); }; },
      // states
      ...Object.fromEntries([['force_enable_resistance', 1], ['force_disable_resistance', -1]].map(([k, sign]) => [k, v => (c) => { const s = typeof c.s === 'number' ? writeState(c.s) : null; if (!s) return; if (isList(v) && get(v, 'clear') === 'yes') delete s.rsf; else s.rsf = sign; if (sign < 0 && s.rsf) s.rst = 0; }])),
      start_resistance: () => (c) => { const s = typeof c.s === 'number' ? writeState(c.s) : null; if (s) { if (s.rsf === -1) delete s.rsf; s.rst = Math.max(s.rst || 0, 10); } }, cancel_resistance: () => (c) => { const s = typeof c.s === 'number' ? writeState(c.s) : null; if (s) s.rst = 0; },
      set_province_controller: v => (c) => { const id = stateWith(isList(v) ? get(v, 'id', '') : v), t = landlord(c); if (id && t && provincesOf(stateOf(id)).length < 2) setHolder(id, t); else met.add('effect set_province_controller'); },
      set_state_province_controller: v => { const t = toTag(get(v, 'controller', '')), fits = conditions(get(v, 'limit', NONE)); return (c) => { if (typeof c.s === 'number' && t(c) && fits(into(c, holder(c.s))) !== false) setHolder(c.s, t(c)); }; },
      set_game_rule: v => () => { W.gr = { ...W.gr, [get(v, 'rule', '')]: get(v, 'option', '') }; },
    });
    const amountIn2 = (v) => { const n = number(isList(v) ? get(v, 'value', '0') : v); return c => valueOf(n, c) || 0; };
    const FREEDOM_POINTS = 1000;  // an estimate: how many points of autonomy lead from no freedom to all of it
    const contest = (v, on) => { const to = who(v); return (c) => { const x = to(c), [id, t] = typeof c.s === 'number' ? [c.s, x] : [x, landlord(c)], s = typeof id === 'number' ? writeState(id) : null; if (s && typeof t === 'string') s.cto = [...(s.cto || NONE).filter(k => k !== t), ...(on ? [t] : NONE)]; }; };
    const learnDoctrine = (v) => (c) => { const x = here(c); x.tech[v] = 1; touchTech(landlord(c)); };
    // A counted ship changes hands where the fleets are only numbers.
    const sail2 = (from, to, kind) => { const k = Math.min(3, shipSort(kind)) - 1, a = country(from), b = country(to), n = Math.min(SHIP_SIZE[k], navyOf(from)[k]); if (!(n > 0)) return; a.navy = (from === tag && a.navy ? a.navy : navyOf(from)).map((x, i) => (i === k ? Math.max(0, round2(x - n)) : x)); b.navy = (to === tag ? b.navy || [0, 0, 0] : navyOf(to)).map((x, i) => (i === k ? round2(x + n) : x)); };
    // Free, as a dependency, on all that the country owns or holds of it.
    function releaseOn(by, n, held2) {
      if (!n || n === by) return;
      const x = country(n), mine2 = [...new Set([...ownedBy(by), ...(held2 ? heldBy(by) : NONE)])];
      x.gone = 0; x.born = 1; touch(n);
      for (const id of mine2) { const s = stateOf(id); if (s.cores.includes(n) && !s.cores.includes(by)) giveState(id, n); }
      if (!ownedBy(n).length) return;
      note('map', T('{0}, {1} ülkesinin kuklası oldu', countryName(n), countryName(by)));
      subdue(n, by, 'autonomy_puppet');
      if (warKnown) { goHome(); looseEnds(); }
      heed();
      onAction('on_release_as_puppet', n, by);
    }

    Object.assign(EFFECTS, {
      // Whoever has a licence may build the model without knowing how.
      create_production_license: v => { const t = toTag(get(v, 'target', '')), what = get(get(v, 'equipment', NONE), 'type', ''); return (c) => { const x = peek(t(c)) || (t(c) && country(t(c))); if (x && what) { x.lic = { ...x.lic, [what]: landlord(c) }; onOffer = null; } }; },
      create_import: v => { const from = toTag(get(v, 'exporter', get(v, 'target', ''))), kind = get(v, 'resource', ''), n = number(get(v, 'factories', get(v, 'amount', '1'))), per = find(v, 'factories') ? 1 : PER_TRADE; return (c) => { const x = here(c); if (from(c) && kind) x.imp = { ...x.imp, [kind]: (x.imp[kind] || 0) + Math.max(1, Math.round((valueOf(n, c) || 0) / per)) }; riches.clear(); }; },
    });

    // A song or a sound changes nothing in the world: the page plays it. Once is enough, however many countries ask for it.
    const LOUD = { play_song: 'songs', scoped_play_song: 'songs', sound_effect: 'effects', scoped_sound_effect: 'effects' };
    function sounding(v, of) {
      const id = isList(v) ? get(v, 'song', get(v, 'sound', get(v, 'name', ''))) : v;
      return () => { if (id && W.running && !W.quiet && !looking && !stops.some(s => s.kind === 'sound' && s.id === id && s.of === of)) stops.push({ kind: 'sound', id, of }); };
    }

    const effectCache = new Map();
    function effect(e) {
      const known = effectCache.get(e);
      if (known) return known;
      const { v } = e, k = spelt(e.k, EFFECTS, play.effects);
      let f = null;
      if (EFFECTS[k] && !(isList(v) && (k === 'owner' || k === 'controller'))) try { f = EFFECTS[k](v, e); } catch (_) { f = damaged(e); }
      else if (LOUD[k]) f = sounding(v, LOUD[k]);
      else if (SILENT.has(k)) f = nothing;
      else {
        const list = isList(v) && listKey(k, ['every_', 'random_', 'global_every_'], v);
        const to = isList(v) && scopeKey(k);
        if (list) {
          const when = conditions(get(v, 'limit', [])), run = effects(without(v, 'limit', 'prioritize', 'tooltip', 'random_select_amount', 'include_invisible', ...list[2])), one = list[0] === 'random_';
          const count = Number(get(v, 'random_select_amount', '1'));
          f = (c) => {
            const every = (list[1](c) || []).map(s => into(c, s));
            let items = every.filter(x => when(x) !== false);
            const fit = items.length;
            if (one) { const some = []; while (some.length < count && items.length) some.push(items.splice(Math.floor(random() * items.length), 1)[0]); items = some; }
            if (rec !== null) rec.hits = [fit, every.length, items.length];
            for (const x of items) run(x);
          };
        } else if (to) {
          const run = effects(v);
          f = (c) => { const s = to(c); if (s !== undefined && s !== null && (typeof s === 'string' || stateOf(s))) { if (rec !== null && typeof s === 'string' && s.length === 3 && !exists(s)) rec.ghost = 1; run(into(c, s)); } else if (rec !== null) rec.lost = 1; };
        } else if (play.effects[k] !== undefined) {
          let body = null;
          f = v === 'no' ? nothing : (c) => {
            if (!body) body = compiled(`script:${k}`, () => effects(parse(play.effects[k])));
            nested(() => body(c));
          };
        } else if (NOTED.has(k)) f = nothing;
        else { doubt('effect', e); f = () => { met.add(`effect ${k}`); if (W.running) miss(e); }; }
      }
      effectCache.set(e, f);
      return f;
    }
    const effectsCache = new Map();
    function effects(ast) {
      if (!isList(ast) || !ast.length) return nothing;
      const known = effectsCache.get(ast);
      if (known) return known;
      const steps = [], parts = [], from = origin;
      for (let i = 0; i < ast.length; i++) {
        const e = ast[i];
        if (!e.k || e.k === 'limit') continue;
        if (e.k === 'else' || e.k === 'else_if') continue;
        if (e.k !== 'if') { steps.push(effect(e)); parts.push([e, null]); continue; }
        const arms = isList(e.v) ? armsOf(e.v).map(a => [conditions(a.limit), effects(a.body), a.limit]) : [];
        steps.push((c) => { for (const [when, run] of arms) if (when(c) === true) { run(c); return; } });
        parts.push([e, arms]);
      }
      const only = steps[0], bare = steps.length === 1 ? only : (c) => { for (const s of steps) s(c); };
      const f = (c) => { if (trail === null) bare(c); else if (rec !== null) follow(parts, steps, c); else if (from && (readers.length || (hushed === '' && landlord(c) === trail.who))) record('script', from, landlord(c), () => follow(parts, steps, c), hushed ? { light: 1 } : undefined); else bare(c); };
      effectsCache.set(ast, f);
      return f;
    }

    /* ----- the trace: what a script did, command by command -----

       While a game is followed, every script that runs for the country somebody looks at leaves a record: { no, day, kind,
       id, by: what called it, kids }. In it stands a node for every command: { k: its name, s: its source, at: its scope,
       n: what it changed, kids, and what is special about it: arms: the branches of an `if` that were looked at, hits:
       how many of a list were meant, lost: no such scope, luck and drawn: how the dice fell }. All of this stands outside
       the world, changes nothing in it and draws no random number: a followed game goes on like any other. `no` grows with
       every record and with every change of a watched value, so that going back in time can take away what came after.
       A light record is not kept: it is there for the author of a change to be known, in scripts that run every day and,
       while something is watched, in those of other countries. */
    let trail = null;           // { who, hooks, list, no }; null: nobody follows, and scripts run without a detour
    let rec = null;             // the node that the next one belongs to
    let page = null;            // of the record being written: { root, size, looks, light, and how things stand between two commands: near, now }
    let hushed = '';            // the daily, weekly or monthly on_action that runs
    let causes = new WeakMap(); // an event on its way -> what called it
    const causeBook = new Map(); // the same by its name, for when the game was loaded in between -> [[day, cause], ...]
    const OFTEN = /^on_(?:daily|weekly|monthly)(?:_|$)/, MOST_NODES = 500, MOST_LOOKS = 200, MOST_RECORDS = 200, MOST_HOOKS = 40, MOST_CAUSES = 2000;
    const watches = new Map();  // name -> { read, seen: [[day, value, no]], by: [{ n, day, a, b, s, kind, id, no }] }
    let halts = [];             // { id, k, v, read, was, by }: where the player wants the time to stop
    let readers = [];           // those of both that are read before and after every command

    /* The trace explains conditions and reads watched values in the middle of a script. Whatever that fills in, creates or
       draws on its way is put back, so that the script goes on as if nobody had looked. Sums that are kept matter as much
       as the world: a script may see one that is a little old, and has to see the same one while it is followed. */
    function aside(read) {
      if (looking) return read();
      const maps = [modifiers, moods, riches, factories, sums, ...spare, bare, loose, techSums, mights, held], all = countedAt !== moves || pledges;
      const old = maps.map(m => (all ? [...m] : m.size)), refs = [countedAt, funders && all ? new Map(funders) : funders, stirring, owned, techFrontier, onOffer, worked, steps], dice = [W.seed, W.dice, W.asked];
      looking = true;
      strays = [];
      try { return read(); } finally {
        looking = false;
        for (const t of strays) delete W.c[t];
        [countedAt, funders, stirring, owned, techFrontier, onOffer, worked, steps] = refs;
        [W.seed, W.dice, W.asked] = dice;
        maps.forEach((m, i) => {
          if (all) { m.clear(); for (const x of old[i]) if (m instanceof Map) m.set(x[0], x[1]); else m.add(x); }
          else if (m.size > old[i]) { let n = 0; for (const k of m.keys()) if (n++ >= old[i]) m.delete(k); }  // nothing goes while somebody looks: what is new stands at the end
        });
      }
    }
    const copyOf = (vars) => { const out = {}; for (const k in vars) out[k] = isList(vars[k]) ? vars[k].slice() : vars[k]; return out; };
    // The same scopes with temporary variables of their own: a condition may write some.
    function twin(c) { const x = new Ctx(c.s, c.r, c.f, null, c.more); x.p = c.p; x.t = copyOf(c.t); x.tg = c.o.tg ? { ...c.o.tg } : null; return x; }
    const whyAside = (ast, c) => aside(() => judge(ast, c));

    const jobName = (job) => `${job.id}|${job.to}|${job.from}|${job.at === undefined ? '' : job.at}`;
    function setCause(job, by) {
      causes.set(job, by);
      const name = jobName(job), list = causeBook.get(name) || [];
      causeBook.delete(name);  // the newest stand at the end
      causeBook.set(name, [...list.filter(x => x[0] <= W.day), [W.day, by]].slice(-20));
      if (causeBook.size > MOST_CAUSES) causeBook.delete(causeBook.keys().next().value);
    }
    function causeFor(job) {
      if (causes.has(job)) return causes.get(job);
      const list = (causeBook.get(jobName(job)) || NONE).filter(x => x[0] <= W.day);
      return list.length ? list[list.length - 1][1] : null;
    }
    const causeNow = () => (page !== null ? { no: page.light ? 0 : page.root.no, day: W.day, kind: page.root.kind, id: page.root.id, i: page.root.i, part: page.root.part, ...(page.root.t !== trail.who ? { t: page.root.t } : {}) } : hushed ? { no: 0, day: W.day, kind: 'hook', id: hushed } : null);
    const causeOf = (job) => (trail !== null && causeFor(job)) || (rec !== null ? causeNow() : null);
    // What a light record leads to for the followed country is a record of its own.
    const ownRecord = (t) => rec === null || (page.light && t === trail.who);
    function record(kind, id, t, run, more) {
      if (trail === null || (rec === null && t !== trail.who && !readers.length)) return run();
      const home = rec, old = page, quiet = hushed, light = (rec === null && t !== trail.who) || Boolean(more && more.light), own = light ? rec === null : ownRecord(t), node = { kind, id, t, ...more, kids: [] };
      if (!own) { if (page.size < MOST_NODES) { page.size++; home.kids.push(node); } }
      else {
        if (!light) node.no = ++trail.no;
        node.day = W.day;
        page = { root: node, size: 0, looks: 0, light, near: null, now: null };
      }
      rec = node;
      if (!light && kind !== 'hook') hushed = '';
      try { return run(); } finally {
        rec = home; page = old; hushed = quiet;
        if (own && !light && (node.kids.length || kind === 'option' || node.shown)) keep(node);
      }
    }
    function keep(node) {
      const { list } = trail;
      list.push(node);
      if (node.kind === 'hook' && OFTEN.test(node.id)) { const often = list.filter(x => x.kind === 'hook' && OFTEN.test(x.id)); if (often.length > MOST_HOOKS) list.splice(list.indexOf(often[0]), 1); }
      if (list.length > MOST_RECORDS) list.shift();
    }
    // An event that was called and did not happen.
    function stayed(job, why, asks) {
      if (trail === null || (rec === null && job.to !== trail.who)) return;
      const by = causeOf(job), node = { kind: 'event', id: job.id, t: job.to, by, stayed: why, ...(asks ? { why: asks() } : {}), kids: [] };
      if (!ownRecord(job.to)) { if (page.size < MOST_NODES) { page.size++; rec.kids.push(node); } } else if (by) { node.no = ++trail.no; node.day = W.day; keep(node); }
    }
    function follow(parts, steps, c) {
      const home = rec, book = page;
      for (let i = 0; i < steps.length; i++) {
        if (book.size >= MOST_NODES) {  // nothing is written down any more: what the command says about itself belongs to nobody
          book.root.cut = 1;
          rec = { kids: [] };
          try { steps[i](c); } finally { rec = home; }
          continue;
        }
        const [e, arms] = parts[i], node = { k: e.k, s: '', at: c.s, kids: [] };
        let old = null;
        book.size++;
        home.kids.push(node);
        rec = node;
        try {
          if (arms !== null) {
            node.arms = [];
            for (const [when, run, limit] of arms) {
              const asks = limit.length > 0 && !book.light, before = asks ? twin(c) : null, r = when(c);
              node.arms.push({ ok: r, ...(asks ? { why: whyAside(limit, before) } : { bare: limit.length ? 0 : 1 }) });
              if (r === true) { run(c); break; }
            }
          } else if (holds(e)) {
            steps[i](c);
            node.s = isList(e.v) && node.kids.length ? '' : source(e).slice(0, 300);
          } else {
            // How things stood after the command before is how they stand now.
            const was = readers.length ? book.now || valuesNow() : null, from = trail.no;
            if (!book.light && book.looks < MOST_LOOKS) { book.looks++; old = lookNear(e, c); }
            book.now = book.near = null;
            steps[i](c);
            if (!book.light) node.s = isList(e.v) && node.kids.length ? '' : source(e).slice(0, 300);
            if (old !== null) { const seen = new Set(), below = (x) => { for (const k of x.kids) { for (const n of k.n || NONE) seen.add(n); below(k); } }; below(node); node.n = changesNear(old, c, seen.size > 0).filter(n => !seen.has(n)); }
            else if (!book.light) node.short = 1;
            if (was !== null) book.now = blame(was, from, node, e);
            if (!(node.n || NONE).length && !node.kids.length) { if (NOTED.has(e.k) || (!EFFECTS[e.k] && !SILENT.has(e.k) && play.effects[e.k] === undefined)) node.none = 1; else if (SILENT.has(e.k)) node.quiet = 1; }
          }
        } finally { rec = home; if (old !== null) rewritten = old.outer; }
      }
    }
    // Commands that only hold others: what changes in them is said there.
    const HOLDERS = new Set('hidden_effect random random_list effect_tooltip while_loop_effect for_loop_effect for_each_loop for_each_scope_loop random_scope_in_array meta_effect capital_scope'.split(' '));
    const holding = new Map();
    function holds(e) {
      let yes2 = holding.get(e);
      if (yes2 === undefined) {
        const { k, v } = e, scope = isList(v) && (k === 'owner' || k === 'controller');
        holding.set(e, yes2 = HOLDERS.has(k) || scope || (!EFFECTS[k] && !SILENT.has(k) && (play.effects[k] !== undefined || (isList(v) && Boolean(listKey(k, ['every_', 'random_', 'global_every_'], v) || scopeKey(k))))));
      }
      return yes2;
    }
    // What a command may have changed: the countries of its scopes and those that it names, the states that it writes, and
    // what belongs to the whole world. To look at every country for every command would take too long.
    const namedBy = new Map();
    function spelledIn(e) {
      let known = namedBy.get(e);
      if (!known) { const s = source(e); namedBy.set(e, known = [[...new Set(s.match(/\b[A-Z][A-Z0-9]{2}\b/g) || NONE)].filter(t => t !== 'NOT' && t !== 'AND'), [...new Set(s.match(/\b(?:var|event_target):[\w.^@]+/g) || NONE)].map(x => scopeKey(x)).filter(Boolean)]); }
      return known;
    }
    // Not compared: what every command moves, and what is compared in another way.
    const UNSAID = new Set('v tag day start hour gv seed c s fired as dlc hist hist2 ai due idle last live calm hand dice asked logged past late running quiet mile woke easy men'.split(' '));
    const same = (a, b) => Object.is(a, b) || (isList(a) && isList(b) && a.length === b.length && a.every((x, i) => Object.is(x, b[i])));
    function lookNear(e, c) {
      const [named2, spelled2] = spelledIn(e), ts = new Set([landlord(c), trail.who, ...named2]), near = page.near || { c: {}, rest: {}, gv: null };
      const add = (s) => { const t = typeof s === 'number' ? (stateOf(s) || NOTHING).owner : typeof s === 'string' && s.length > 3 ? s.slice(4, 7) : s; if (t) ts.add(t); };
      for (const s of [c.s, c.r, c.f, c.p && c.p.s]) add(s);
      if (spelled2.length) aside(() => { for (const to of spelled2) add(to(c)); });
      const old = { c: {}, n: Object.keys(W.c).length, t: copyOf(c.t), tg: { ...c.o.tg }, rest: {}, gv: near.gv || copyOf(W.gv), outer: rewritten };
      for (const t of ts) old.c[t] = near.c[t] !== undefined ? near.c[t] : W.c[t] ? JSON.stringify(W.c[t]) : '';
      for (const k in W) if (!UNSAID.has(k)) old.rest[k] = near.rest[k] !== undefined ? near.rest[k] : JSON.stringify(W[k]);
      rewritten = new Map();
      return old;
    }
    function changesNear(old, c, said) {
      const was = { c: {}, s: {} }, now = { c: [], s: [], gv: [] }, near = page.near = { c: {}, rest: {}, gv: old.gv }, out = [], mine = rewritten;
      let other = false;
      rewritten = old.outer;
      if (rewritten !== null) for (const [id, s] of mine) if (!rewritten.has(id)) rewritten.set(id, s);
      for (const t in old.c) {
        const s = near.c[t] = W.c[t] ? JSON.stringify(W.c[t]) : '', a = old.c[t] || (s && JSON.stringify(blank(t)));
        if (s && s !== a) { now.c.push(t); was.c[t] = JSON.parse(a); }
      }
      if (Object.keys(W.c).length !== old.n) for (const t in W.c) if (W.c[t].was && !(t in old.c)) now.c.push(t);
      for (const [id, s] of mine) { const a = s || JSON.stringify(baseStates.get(id)); if (W.s[id] && JSON.stringify(W.s[id]) !== a) { now.s.push(id); was.s[id] = JSON.parse(a); } }
      for (const k in W) if (!UNSAID.has(k)) { const s = near.rest[k] = JSON.stringify(W[k]), a = old.rest[k]; if (s !== a) other = true; was[k] = s === a ? W[k] : a === undefined ? undefined : JSON.parse(a); }
      for (const k of new Set([...Object.keys(old.gv), ...Object.keys(W.gv)])) if (!same(old.gv[k], W.gv[k])) now.gv.push(k);
      if (other && W.c[tag] && !now.c.includes(tag)) { now.c.push(tag); was.c[tag] = W.c[tag]; }  // its missions and focuses stand beside it
      was.gv = { ...old.gv };
      other = other || now.c.length > 0 || now.s.length > 0 || now.gv.length > 0;
      if (other) out.push(...changes(was, now));
      for (const k of now.gv) if (k in W.gv) near.gv[k] = isList(W.gv[k]) ? W.gv[k].slice() : W.gv[k]; else delete near.gv[k];
      const part = (a, b, name, show) => { for (const k of new Set([...Object.keys(a), ...Object.keys(b)])) if (!same(a[k], b[k])) out.push(`${name} ${k}: ${show(a[k])} → ${show(b[k])}`); };
      const plainly = (x) => (x === undefined || x === null ? '−' : isList(x) ? `[${x.length}]` : typeof x === 'number' ? num(x) : typeof x === 'object' ? '…' : String(x));
      part(old.t, c.t, T('geçici'), plainly);
      part(old.tg, c.o.tg || NOTHING, T('hedef'), x => (x === undefined || x === null ? '−' : plain(scopeName(x))));
      if (other && !out.length && !said) out.push(T('Bir şey değişti, ama burada adı yok'));
      return out;
    }

    /* what is watched, and where the time stops */

    // A condition, or null: the name of a value. `my_variable > 5` is meant as check_variable would read it.
    function asked(text2) {
      const ast = parse(`${text2}\n`), [e] = ast;  // read apart from the mod's own code, which may hold the same line
      if (!ast.length || (ast.length === 1 && !e.k)) return null;
      return ast.length === 1 && !isList(e.v) && !TRIGGERS[e.k] && !BUILDING_KEYS.has(e.k) && !resourceNames.includes(e.k) && play.triggers[e.k] === undefined && !ideologies.includes(e.k) ? parse(`check_variable = { ${text2}\n}`) : ast;
    }
    function readerOf(text2) {
      const ast = asked(text2);
      if (ast) { const when = compiled(TYPED, () => conditions(ast)); return () => when(self(trail.who)); }
      const n = compiled(TYPED, () => number(text2));
      return () => { const x = valueOf(n, self(trail.who)); return x === undefined ? null : isList(x) ? x.length : x; };
    }
    const readSafely = (w) => { try { return w.read(); } catch (_) { return null; } };
    const valueNow = (w) => aside(() => readSafely(w)), valuesNow = () => aside(() => readers.map(readSafely));
    const listReaders = () => { readers = [...watches.values(), ...halts.filter(h => h.read)]; };
    // Who changed it. Of commands in commands the inner one is named; the outer one only for what it did besides.
    function blame(was, from, node, e) {
      const now = valuesNow();
      readers.forEach((w, i) => {
        const last = w.by[w.by.length - 1], a = last && last.n > from ? last.b : was[i], b = now[i];
        if (Object.is(a, b)) return;
        w.by.push({ n: ++trail.no, day: W.day, a, b, s: source(e).slice(0, 200), at: node.at, ...causeNow() });
        if (w.by.length > 200) w.by.splice(0, 50);
      });
      return now;
    }
    // Once a day: what the watched values are now, and whether the time is to stop.
    function endOfDay() {
      if (!readers.length) return;
      const now = valuesNow();
      readers.forEach((w, i) => {
        const v = now[i];
        if (w.seen) {
          const last = w.seen[w.seen.length - 1];
          if (last && Object.is(last[1], v)) return;
          w.seen.push([W.day, v, trail.no]);
          if (w.seen.length > 600) w.seen = w.seen.filter((_, i2) => i2 % 2 || i2 > 500);
          return;
        }
        const last = w.by[w.by.length - 1];
        if (w.k === 'when' ? v === true && w.was !== true : !Object.is(v, w.was)) stops.push({ kind: 'halt', id: w.id, a: w.was, b: v, no: last && Object.is(last.b, v) ? last.no : 0 });
        w.was = v;
      });
    }
    // Something with a name happens; `whole`: that name with its target, as in buy@GER. Its record comes next.
    function reached(kind, id, t, whole = id) {
      if (!halts.length || trail === null || t !== trail.who) return;
      for (const h of halts) if (h.k === kind && (h.v === id || h.v === whole)) stops.push({ kind: 'halt', id: h.id, no: ownRecord(t) ? trail.no + 1 : page.root.no });
    }
    const settleHalts = () => { const list = halts.filter(h => h.read), now = aside(() => list.map(readSafely)); list.forEach((h, i) => { h.was = now[i]; }); };
    // What a line in the list of halts means: a condition, an event, a focus, a decision, or a value that changes.
    const isDecision = (v) => decisions.has(v) || seekers.has(v);
    const haltKind = (v) => (asked(v) ? 'when' : events.has(v) ? 'event' : groveOf(trail === null ? tag : trail.who).byId.has(v) ? 'focus' : isDecision(v) || isDecision(v.split('@')[0]) ? 'decision' : 'value');
    function haltAt(v) {
      const k = haltKind(v), known = halts.find(h => h.v === v && h.k === k);
      if (known) return known;  // it goes on waiting: what has changed since the day before still counts
      const h = { id: v, k, v, read: null, was: null, by: [] };
      if (k === 'when' || k === 'value') { try { h.read = readerOf(v); h.was = valueNow(h); } catch (_) { h.read = null; } }
      return h;
    }

    /* ----- things of a country: people, organizations, special projects, its agency, and what a faction wants -----

       A scope may be such a thing as well: 'mio:GER:token', 'man:GER:token' or 'spp:GER:token'. A country keeps
       org: { token: { f: funds, z: size, t: { trait: day }, pol: policy, cd: until when no other one, fl, v, b: what
       scripts changed } }, chr: { person: { fl, v, t: { trait: until }, no: { trait: 1 }, sci: { field: level }, x: { field:
       experience }, hurt: until, n: name } }, spj: the special projects, spy: the agency. Numbers that are in no file
       here are estimates: ESTIMATE names them, so that the page can say so. */
    const thing = (kind, t, id) => `${kind}:${t}:${id}`;
    const partOf = (s, kind) => (typeof s === 'string' && s.length > 3 && s.startsWith(kind) ? s.slice(8) : '');
    const insideOf = (s, t, more) => { const c = new Ctx(s, s, t, null); if (more) Object.assign(c.t, more); return c; };  // its own scope, FROM: the country
    const ESTIMATE = { firstSize: 500, eachSize: 250, designer: 0.2, maker: 0.1, fromStudy: 2, fromMade: 0.1, setUp: 30, breakDay: 1, breakNeed: 100, skillDays: 200, topSkill: 5, bySkill: 0.15, choose: 30, agencyDays: 30, agencyWorks: 5, recruit: 30, network: 0.6, cipher: 1500, crack: 10, operation: 30 };
    const localOf = (t, id) => text(`${t}_${id}`) || text(id) || id;  // names: that of the country before the general one
    const flat = (ast) => numbers(isList(ast) ? ast : []);
    const yesUnless = (ast, k) => conditions(get(ast, k, []));
    // Bonuses of equipment: [what kind, which value, by how much].
    const boonLines = (ast) => (isList(ast) ? ast : []).flatMap(e => (isList(e.v) ? flat(e.v).map(([k, n]) => [e.k, k, n]) : NONE));
    const gearGroup = once(id => new Set(words(get(parse((play.gearGroups || {})[id] || ''), 'equipment_type', []))));
    const gearWords = once(id => new Set(String(inherited(id, 'ty') || '').split(' ').filter(Boolean)));
    function isA(id, kind, depth = 0) {
      const g = gearOf(id) || gear.get(id);
      if (!g) return id === kind;
      if (kind === g.id || kind === g.of || kind === g.base || gearWords(g.base || g.id).has(kind)) return true;
      if (depth < 5 && (play.gearGroups || NOTHING)[kind] !== undefined) for (const k of gearGroup(kind)) if (isA(id, k, depth + 1)) return true;
      return false;
    }

    /* people */
    const NO_PERSON = Object.freeze({ fl: NOTHING, v: NOTHING, t: NOTHING, no: NOTHING, x: NOTHING });
    const personOf = (t, id) => (country(t).chr || NOTHING)[id] || NO_PERSON;
    function writePerson(t, id) { const c = country(t), all = c.chr || (c.chr = {}); return all[id] || (all[id] = { fl: {}, v: {}, t: {}, no: {}, x: {} }); }
    const roleIn = (id, role) => get(parse(play.characters[id] || ''), role);
    const peopleIn = (t) => Object.keys(country(t).men).filter(id => country(t).men[id]);
    const knowsPeople = (t) => t === tag || full;
    const skillsOf = once(id => { const r = roleIn(id, 'scientist'); return r === undefined ? NOTHING : { of: Object.fromEntries(flat(get(r, 'skills', []))), traits: words(get(r, 'traits', [])), shown: conditions(get(r, 'visible', [])) }; });
    const isScientist = (t, id) => !personOf(t, id).out && Boolean(personOf(t, id).sci || skillsOf(id).of);
    const scientistsOf = (t) => peopleIn(t).filter(id => isScientist(t, id) && (!skillsOf(id).shown || skillsOf(id).shown(insideOf(thing('man', t, id), t)) !== false));
    const skillIn = (t, id, spec) => (personOf(t, id).sci || NOTHING)[spec] ?? (skillsOf(id).of || NOTHING)[spec] ?? 1;
    const isHurt = (t, id) => (personOf(t, id).hurt || 0) > W.day;
    const postsOf = (id) => [...people.values()].filter(i => i.person === id);
    // Every trait of a person, whatever they serve as.
    function traitsOf(t, id) {
      const c = country(t), p = personOf(t, id), out = new Set([...(c.gen[id] || { t: NONE }).t, ...(skillsOf(id).traits || NONE), ...postsOf(id).flatMap(i => i.traits)]);
      for (const g in c.leads) if (c.leads[g].id === id) for (const x of c.leads[g].traits || NONE) out.add(x);
      for (const x in p.t) if (!p.t[x] || p.t[x] > W.day) out.add(x);
      for (const x in p.no) out.delete(x);
      return out;
    }
    function giveTrait(t, id, trait, days = 0) {
      const c = country(t), p = writePerson(t, id), g = c.gen[id];
      delete p.no[trait];
      p.t[trait] = days ? W.day + days : 0;
      if (g && !g.t.includes(trait)) { g.t = [...g.t, trait]; leads.clear(); }
      for (const i in c.leads) if (c.leads[i].id === id) { c.leads[i] = { ...c.leads[i], traits: [...new Set([...(c.leads[i].traits || NONE), trait])] }; touch(t); }
    }
    function takeTrait(t, id, trait) {
      const c = country(t), p = writePerson(t, id), g = c.gen[id];
      delete p.t[trait];
      p.no[trait] = 1;
      if (g) { g.t = g.t.filter(x => x !== trait); leads.clear(); }
      for (const i in c.leads) if (c.leads[i].id === id) { c.leads[i] = { ...c.leads[i], traits: (c.leads[i].traits || NONE).filter(x => x !== trait) }; touch(t); }
    }
    // Who is meant: the person named in the command, else the one whose scope this is.
    const whom = (v) => { const e = isList(v) ? get(v, 'character') : undefined, to = e === undefined ? null : scopeKey(e); return (c) => { const s = to ? to(c) : c.s, id = partOf(s, 'man'); return id ? [s.slice(4, 7), id] : e !== undefined && !to ? [landlord(c), e] : null; }; };
    const toPerson = (v, act) => { const w = whom(v); return (c) => { const p = w(c); if (p) act(p[0], p[1], c); else problem(T('Bu komut bir karakterin içinde yazılmalı.')); }; };
    const ofPerson = (read) => (c) => { const id = partOf(c.s, 'man'); return id ? read(c.s.slice(4, 7), id, c) : null; };
    const servesAs = (cat) => ofPerson((t, id) => postsOf(id).some(i => i.cat === cat && i.id in country(t).ideas));
    const fieldsOf = (v) => (v === 'all' ? specs() : [v]);

    /* organizations */
    const ORG = 'military_industrial_organization_';
    // One may be made from another: it says what it leaves out, adds and changes.
    function orgTree(id, depth = 0) {
      const own = parse((play.orgs || NOTHING)[id] || ''), from = get(own, 'include');
      if (!from || depth > 8 || play.orgs[from] === undefined) return own;
      const OWN = new Set(['include', 'delete_included_values', 'remove_trait', 'override_trait', 'add_trait', 'trait', 'initial_trait']), token = (e) => get(e.v, 'token');
      const merged = (base, part) => { const drop = new Set([...words(get(part, 'delete_included_values', [])), ...part.map(e => e.k)]); return [...base.filter(e => !drop.has(e.k)), ...part.filter(e => e.k !== 'delete_included_values')]; };
      const gone = new Set([...words(get(own, 'delete_included_values', [])), ...own.filter(e => !OWN.has(e.k)).map(e => e.k)]), out = new Set(all(own, 'remove_trait').flatMap(e => words(e.v)));
      const changes = new Map(all(own, 'override_trait').map(e => [token(e), e.v])), first = get(own, 'initial_trait');
      const base = orgTree(from, depth + 1).filter(e => !gone.has(e.k) && !(e.k === 'trait' && out.has(token(e))))
        .map(e => (e.k === 'trait' && changes.has(token(e)) ? { ...e, v: merged(e.v, changes.get(token(e))) } : e.k === 'initial_trait' && isList(first) ? { ...e, v: merged(e.v, first) } : e));
      return [...base, ...own.filter(e => !OWN.has(e.k)), ...(first && !find(base, 'initial_trait') ? [find(own, 'initial_trait')] : NONE), ...own.filter(e => e.k === 'trait' || e.k === 'add_trait').map(e => ({ ...e, k: 'trait' }))];
    }
    const benefit = (v) => ({ limit: words(get(v, 'limit_to_equipment_type', [])), gear: flat(get(v, 'equipment_bonus', [])), make: flat(get(v, 'production_bonus', [])), own: flat(get(v, 'organization_modifier', [])) });
    const orgOf = once((id) => {
      const ast = orgTree(id), on = {}, first = get(ast, 'initial_trait'), hook = (k) => { const v = get(ast, k); on[k] = v ? effects(v) : nothing; };
      for (const k of ['on_design_team_assigned_to_tech', 'on_design_team_assigned_to_variant', 'on_industrial_manufacturer_assigned', 'on_industrial_manufacturer_unassigned', 'on_tech_research_cancelled', 'on_tech_research_completed']) hook(k);
      const traits = new Map(all(ast, 'trait').filter(e => isList(e.v)).map((e) => {
        const { v } = e, at = get(v, 'position', []), need = [];
        for (const p of all(v, 'parent')) { const list = words(get(p.v, 'traits', [])); need.push([list, Number(get(p.v, 'num_parents_needed', '1')) || 1]); }
        for (const p of all(v, 'any_parent')) need.push([words(p.v), 1]);
        for (const p of all(v, 'all_parents')) need.push([words(p.v), words(p.v).length]);
        return [get(v, 'token', ''), {
          id: get(v, 'token', ''), key: get(v, 'name', `${id}_${get(v, 'token', '')}`), need, xor: words(get(v, 'mutually_exclusive', [])), shown: yesUnless(v, 'visible'), ready: yesUnless(v, 'available'),
          done: effects(get(v, 'on_complete', [])), x: Number(get(at, 'x', '0')) || 0, y: Number(get(at, 'y', '0')) || 0, near: get(v, 'relative_position_id', ''), gold: get(v, 'special_trait_background') === 'yes', ai: weight(get(v, 'ai_will_do', undefined), 1), ...benefit(v),
        }];
      }));
      return {
        id, ast, key: get(ast, 'name', id), allowed: yesUnless(ast, 'allowed'), shown: yesUnless(ast, 'visible'), ready: yesUnless(ast, 'available'), kinds: words(get(ast, 'equipment_type', [])), cats: words(get(ast, 'research_categories', [])),
        bonus: Number(get(ast, 'research_bonus', String(RULE('DESIGN_TEAM_RESEARCH_BONUS', 0.1)))) || 0, room: Number(get(ast, 'task_capacity', String(RULE('DEFAULT_INITIAL_TASK_CAPACITY', 2)))) || 0,
        first: isList(first) ? { id: 'initial_trait', key: get(first, 'name', `${id}_initial_trait`), ...benefit(first) } : null, traits, on,
      };
    });
    const policyOf = once((id) => {
      const ast = parse(play.orgPolicies[id]);
      return { id, ast, key: get(ast, 'name', id), cost: Number(get(ast, 'cost', String(RULE('DEFAULT_INITIAL_POLICY_ATTACH_COST', 25)))) || 0, wait: Number(get(ast, 'cooldown', String(RULE('DEFAULT_INITIAL_ATTACH_POLICY_COOLDOWN', 180)))) || 0,
        allowed: yesUnless(ast, 'allowed'), shown: yesUnless(ast, 'visible'), ready: yesUnless(ast, 'available'), gear: boonLines(get(ast, 'equipment_bonus')), make: boonLines(get(ast, 'production_bonus')), own: flat(get(ast, 'organization_modifier', [])),
        start: effects(get(ast, 'on_add', [])), end: effects(get(ast, 'on_remove', [])) };
    });
    // `allowed` is read once, when the game starts.
    const orgLists = new Map();
    function orgsOf(t) {
      let list = orgLists.get(t);
      if (!list) orgLists.set(t, list = Object.keys(play.orgs || NOTHING).filter(id => mayHave('org', id, t, orgOf(id))));
      return list;
    }
    // Most conditions only name countries. What the others said on the first day is kept with the game.
    const LASTING = new Set(['original_tag', 'tag', 'always', 'has_dlc', 'AND', 'OR', 'NOT']);
    const lasting = (ast) => !isList(ast) || ast.every(e => LASTING.has(e.k) && (!isList(e.v) || lasting(e.v)));
    const mayHave = (kind, id, t, d) => { const first = ((W.may || NOTHING)[`${kind}:${id}`] || NOTHING)[t]; return first !== undefined ? first === 1 : d.allowed(self(t)) !== false; };
    function firstChoice() {
      const may = W.may || {}, want = [...Object.keys(play.orgs || NOTHING).map(id => ['org', id, orgOf(id)]), ...Object.keys(play.projects || NOTHING).map(id => ['project', id, projectOf(id)])].filter(([kind, id, d]) => !lasting(get(d.ast, 'allowed', [])) && !may[`${kind}:${id}`]);
      if (!want.length) return;
      const there = everyCountry();
      for (const [kind, id, d] of want) { const said = may[`${kind}:${id}`] = {}; for (const t of there) said[t] = d.allowed(self(t)) === false ? 0 : 1; }
      W.may = may;
      orgLists.clear(); projectLists.clear();
    }
    const NO_ORG = Object.freeze({ f: 0, z: 1, t: NOTHING, pol: '', cd: 0, fl: NOTHING, v: NOTHING, b: NOTHING });
    const orgBox = (t, id) => (country(t).org || NOTHING)[id] || NO_ORG;
    function writeOrg(t, id) { const c = country(t), all = c.org || (c.org = {}); return all[id] || (all[id] = { f: 0, z: 1, t: {}, pol: '', cd: 0, fl: {}, v: {}, b: {} }); }
    const orgScope = (t, id) => insideOf(thing('mio', t, id), t);
    const orgShown = (t, id) => orgOf(id).shown(orgScope(t, id)), orgReady = (t, id) => { const a = orgShown(t, id); return a === false ? false : orgOf(id).ready(orgScope(t, id)) === false ? false : a; };
    const orgName = (t, id) => localOf(t, (orgBox(t, id).b.name) || orgOf(id).key);
    const orgParts = (t, id) => { const d = orgOf(id), b = orgBox(t, id), out = d.first ? [d.first] : []; for (const k in b.t) { const x = d.traits.get(k); if (x) out.push(x); } return out; };
    // What scripts can change: its usual value, the modifier on top, whether that multiplies.
    const ORG_STATS = {
      research_bonus: [d => d.bonus, 'research_bonus'], task_capacity: [d => d.room, 'task_capacity'], size_up_requirement_factor: [() => 1, 'size_up_requirement'], funds_gain_factor: [() => 1, 'funds_gain'],
      design_team_assign_cost: [() => ESTIMATE.designer, 'design_team_assign_cost', 1], design_team_change_cost: [() => 5, 'design_team_change_cost', 1], industrial_manufacturer_assign_cost: [() => ESTIMATE.maker, 'industrial_manufacturer_assign_cost', 1],
    };
    function orgStat(t, id, key) {
      const [usual, name, times] = ORG_STATS[key], base = orgBox(t, id).b[key] ?? usual(orgOf(id)), k = ORG + name, { pol } = orgBox(t, id);
      let more = mod(t, k);
      for (const part of [...orgParts(t, id), ...(pol && play.orgPolicies[pol] !== undefined ? [policyOf(pol)] : NONE)]) for (const [m, n] of part.own) if (m === k) more += n;
      return Math.max(0, times ? base * (1 + more) : base + more);
    }
    const orgNeed = (t, id) => Math.max(1, (ESTIMATE.firstSize + ESTIMATE.eachSize * (orgBox(t, id).z - 1)) * orgStat(t, id, 'size_up_requirement_factor'));
    const orgPoints = (t, id) => orgBox(t, id).z - 1 - Object.keys(orgBox(t, id).t).length;
    function fund(t, id, n) {
      const b = writeOrg(t, id), old = b.z;
      b.f = Math.max(0, b.f + n);
      for (let need = orgNeed(t, id); b.f >= need && b.z < 200; need = orgNeed(t, id)) { b.f -= need; b.z++; }
      if (b.z > old && t === tag) note('org', T('{0} büyüdü: {1}. boy, yeni özellik seçilebilir', plain(orgName(t, id)), b.z), { id });
    }
    const tasksOf = (id, c = country(tag)) => c.lab.filter(l => l.t && l.m === id).length + c.lines.filter(l => l.m === id).length;
    // Why a trait cannot be taken: done, open, poor (no size to spend), blocked, locked, excluded, hidden.
    function traitState(t, id, x) {
      const b = orgBox(t, id), c = orgScope(t, id);
      if (x.id in b.t) return 'done';
      if (x.shown(c) === false) return 'hidden';
      if (x.xor.some(k => k in b.t)) return 'excluded';
      if (!parentsOf(x, b)) return 'locked';
      return x.ready(c) === false && !W.easy.checks ? 'blocked' : orgPoints(t, id) > 0 || W.easy.free ? 'open' : 'poor';
    }
    const parentsOf = (x, b) => x.need.every(([list, n]) => list.filter(k => k in b.t).length >= n);
    function completeTrait(t, id, key, given = false) {
      const x = orgOf(id).traits.get(key), b = writeOrg(t, id);
      if (!x) { problem(T('{0} kuruluşunda böyle bir özellik yok: {1}', id, key)); return false; }
      if (key in b.t) return false;
      if (given || orgPoints(t, id) < 1) b.z++;
      b.t[key] = W.day;
      renew(t);
      x.done(orgScope(t, id));
      if (t === tag) note('org', T('{0}: {1}', plain(orgName(t, id)), plain(localOf(t, x.key))), { id });
      return true;
    }
    // With everything free a trait needs no size.
    const policyChange = (t, id, k) => (country(t).pol2 || NOTHING)[`${id}@${k}`];
    const policyPrice = (id) => Math.max(0, Math.round((policyChange(tag, id, 'cost') ?? policyOf(id).cost) * Math.max(0, 1 + mod(tag, `${ORG}policy_cost`))));
    const policiesOf = (t, id) => Object.keys(play.orgPolicies || NOTHING).filter(p => policyOf(p).allowed(orgScope(t, id)) !== false);
    function attach(t, id, pol) {
      const b = writeOrg(t, id), old = b.pol;
      if (old === pol) return;
      b.pol = pol;
      renew(t);
      if (old && play.orgPolicies[old] !== undefined) policyOf(old).end(orgScope(t, id));
      if (pol) { b.cd = W.day + Math.round((policyChange(t, pol, 'wait') ?? policyOf(pol).wait) * Math.max(0, 1 + mod(t, `${ORG}policy_cooldown`))); policyOf(pol).start(orgScope(t, id)); }
    }
    // What the maker of a line adds to it.
    function makersPart(l) {
      const { m } = l;
      if (!m || !orgsOf(tag).includes(m)) return null;
      const sum = {}, { pol } = orgBox(tag, m);
      for (const x of orgParts(tag, m)) if (!x.limit.length || x.limit.some(k => isA(l.e, k))) for (const [k, n] of x.make) sum[k] = (sum[k] || 0) + n;
      if (pol && play.orgPolicies[pol] !== undefined) for (const [kind, k, n] of policyOf(pol).make) if (kind === 'same_as_mio' || isA(l.e, kind)) sum[k] = (sum[k] || 0) + n;
      return sum;
    }
    const orgFits = (id, { tech, gear: g }) => (tech ? orgOf(id).cats.some(k => (techs.get(tech).cats || NONE).includes(k)) : orgOf(id).kinds.some(k => isA(g, k)));
    // Gives a research slot or a line to an organization; '' takes it away.
    function engage(kind, i, id) {
      const c = country(tag), at = (kind === 'lab' ? c.lab : c.lines)[i], fits = kind === 'lab' ? { tech: at && at.t } : { gear: at && at.e };
      if (!at || (kind === 'lab' && !at.t) || at.m === id) return false;
      if (id && (!orgsOf(tag).includes(id) || orgReady(tag, id) === false || !orgFits(id, fits) || tasksOf(id) >= orgStat(tag, id, 'task_capacity'))) return false;
      const old = at.m;
      if (id) at.m = id; else delete at.m;
      worked = null; renew(tag);
      if (old && kind === 'line') orgOf(old).on.on_industrial_manufacturer_unassigned(orgScope(tag, old));
      if (id) orgOf(id).on[kind === 'lab' ? 'on_design_team_assigned_to_tech' : 'on_industrial_manufacturer_assigned'](orgScope(tag, id));
      return true;
    }
    const studyHelp = (slot) => (slot.m && orgsOf(tag).includes(slot.m) ? orgStat(tag, slot.m, 'research_bonus') : 0);
    const orgCosts = (c) => { let n = 0; for (const l of c.lab) if (l.t && l.m) n += orgStat(tag, l.m, 'design_team_assign_cost'); for (const l of c.lines) if (l.m) n += orgStat(tag, l.m, 'industrial_manufacturer_assign_cost'); return n; };

    /* bonuses of equipment and of battalions, from spirits, makers, projects and scripts */
    const boons = new Map();
    const renew = (t) => { boons.delete(t); mights.delete(t); if (t === tag) worked = null; };
    function boonsOf(t) {
      let total = boons.get(t);
      if (total) return total;
      const list = [], c = country(t);
      for (const id in c.ideas) { const i = ideaOf(id); if (i && i.gear) for (const b of i.gear) list.push([...b, ideaName(id)]); }
      for (const b of c.gb || NONE) list.push(b);
      for (const l of t === tag ? c.lines : NONE) {
        if (!l.m || !orgsOf(t).includes(l.m)) continue;
        const { pol } = orgBox(t, l.m), name = orgName(t, l.m);
        for (const x of orgParts(t, l.m)) if (!x.limit.length || x.limit.some(k => isA(l.e, k))) for (const [k, n] of x.gear) list.push([l.e, k, n, name]);
        if (pol && play.orgPolicies[pol] !== undefined) for (const [kind, k, n] of policyOf(pol).gear) if (kind === 'same_as_mio' || isA(l.e, kind)) list.push([l.e, k, n, name]);
      }
      boons.set(t, total = { list, of: new Map() });
      return total;
    }
    // { value: by how much } for one model, or null when there is nothing.
    function boonsFor(t, model) {
      const { list, of } = boonsOf(t);
      if (!list.length) return null;
      let sum = of.get(model);
      if (sum === undefined) {
        sum = null;
        for (const [kind, k, n] of list) if (isA(model, kind)) (sum || (sum = {}))[k] = (sum[k] || 0) + n;
        of.set(model, sum);
      }
      return sum;
    }
    const VALUE_NAMES = { sa: 'soft_attack', ha: 'hard_attack', de: 'defense', br: 'breakthrough', ap: 'ap_attack', ar: 'armor_value', hd: 'hardness', sp: 'maximum_speed' };
    function better(t, model, f) {
      const more = boonsFor(t, model);
      if (!more) return f;
      const out = { ...f };
      for (const k in VALUE_NAMES) if (out[k] && more[VALUE_NAMES[k]]) out[k] *= Math.max(0, 1 + more[VALUE_NAMES[k]]);
      return out;
    }
    const priceNow = (t, g, extra = 0) => { const more = boonsFor(t, g.id); return more || extra ? Math.max(0.01, g.cost * Math.max(0.05, 1 + ((more || NOTHING).build_cost_ic || 0) + extra)) : g.cost; };
    const inKind = (unit, kind) => unit === kind || ((units[unit] || NOTHING).cat || NONE).includes(kind);
    const addBoons = (t, lines, name) => { const c = country(t); c.gb = [...(c.gb || NONE), ...lines.map(l => [...l, name])]; renew(t); };
    const addUnitBoons = (t, lines) => { const c = country(t); c.ub = [...(c.ub || NONE), ...lines]; renew(t); };

    /* special projects */
    let specList = null;
    const specs = () => specList || (specList = [...new Set([...Object.keys(play.specs || NOTHING), ...Object.keys(play.projects || NOTHING).map(id => projectOf(id).spec)])].filter(Boolean));
    const yieldOf = (ast) => ({
      ast, land: effects(get(ast, 'country_effects', [])), state: effects(get(ast, 'facility_state_effects', [])), man: effects(get(ast, 'scientist_effects', [])),
      gives: all(ast, 'enable_equipments').filter(e => isList(e.v)).map(e => [conditions(get(e.v, 'limit', [])), e.v.filter(x => !x.k).map(x => x.v)]), gear: boonLines(get(ast, 'equipment_bonus')), units: boonLines(get(ast, 'sub_unit_bonus')),
    });
    const prizeOf = (id, ast) => {
      const between = get(ast, 'threshold', []), options = all(ast, 'option').map(e => ({ id: get(e.v, 'token', ''), key: get(get(e.v, 'narrative', []), 'name', get(e.v, 'token', '')), usual: get(e.v, 'default') === 'yes', out: yieldOf(get(e.v, 'iteration_output', [])) }));
      return { id, key: get(get(ast, 'narrative', []), 'name', id), once: get(ast, 'fire_only_once') === 'yes', min: Number(get(between, 'min', '0')) || 0, max: Number(get(between, 'max', '1000')) || 1000, w: weight(get(ast, 'weight', undefined), RULE('ITERATION_REWARD_DEFAULT_WEIGHT', 1)), allowed: yesUnless(ast, 'allowed'),
        options: options.length ? options : [{ id: '', key: '', usual: true, out: yieldOf(get(ast, 'iteration_output', [])) }] };
    };
    const genericPrize = once((id) => {
      if (play.rewards[id] !== undefined && id !== 'prototype_reward') return prizeOf(id, parse(play.rewards[id]));
      return null;
    });
    const projectOf = once((id) => {
      const ast = parse(play.projects[id]), story = get(ast, 'narrative', []), price = get(ast, 'breakthrough_cost', []), spec = get(ast, 'specialization', '');
      const own = (isList(get(ast, 'unique_prototype_rewards', [])) ? get(ast, 'unique_prototype_rewards', []) : NONE).filter(e => isList(e.v)).map((e, i) => prizeOf(e.k || `${id}_reward_${i + 1}`, e.v));
      return {
        id, ast, spec: isList(spec) ? '' : spec, key: get(story, 'name', id), desc: get(story, 'desc', `${id}_desc`), allowed: yesUnless(ast, 'allowed'), shown: yesUnless(ast, 'visible'), ready: yesUnless(ast, 'available'),
        price: (isList(price) ? price : []).filter(e => e.k).map(e => [e.k, weight(e.v, 0)]), days: Math.max(1, Number(get(ast, 'prototype_time', '1')) || 1), step: Number(get(ast, 'complexity', '10')) || 10, needs: words(get(ast, 'special_project_parent', [])),
        res: flat(get(get(ast, 'resource_cost', []), 'resources', [])), out: yieldOf(get(ast, 'project_output', [])), prizes: [...own, ...words(get(ast, 'generic_prototype_rewards', [])).map(genericPrize).filter(Boolean)], none: weight(get(ast, 'empty_reward_weight', undefined), RULE('DEFAULT_EMPTY_REWARD_WEIGHT', 1)),
      };
    });
    const projectLists = new Map();
    const projectsOf = (t) => { let l = projectLists.get(t); if (!l) projectLists.set(t, l = Object.keys(play.projects || NOTHING).filter(id => mayHave('project', id, t, projectOf(id)))); return l; };
    const NO_LAB = Object.freeze({ done: NOTHING, on: NONE, pts: NOTHING, up: NOTHING, won: NOTHING, eq: NOTHING, kept: NOTHING, fl: NOTHING, v: NOTHING, ask: NONE });
    const labOf = (t) => country(t).spj || NO_LAB;
    const writeLab = (t) => { const c = country(t); return c.spj || (c.spj = { done: {}, on: [], pts: {}, up: {}, won: {}, eq: {}, kept: {}, fl: {}, v: {}, ask: [] }); };
    const projectName = (t, id) => localOf(t, (play.projects || NOTHING)[id] === undefined ? id : projectOf(id).key);
    const facilities = (t, spec) => ownedBy(t).flatMap((id) => { const s = stateOf(id); let n = 0; for (const [b, y] of yards) if (y.spec === spec) n += sound(s, b); return n ? [[id, n]] : NONE; });
    const facilityFor = (spec) => { for (const [b, y] of yards) if (y.spec === spec) return b; return ''; };
    const whereProject = (id) => { const on = labOf(tag).on.find(x => x.id === id); return on ? { s: on.s, m: on.m } : { s: (facilities(tag, projectOf(id).spec)[0] || [0])[0], m: scientistsOf(tag)[0] || '' }; };
    const roomIn = (t, spec, id) => (facilities(t, spec).find(x => x[0] === id) || [0, 0])[1] - labOf(t).on.filter(x => x.s === id && projectOf(x.id).spec === spec).length;
    const priceOfProject = (t, id) => projectOf(id).price.map(([k, w]) => [k, Math.max(0, Math.round((w(self(t)) || 0) * 100) / 100)]).filter(x => x[1]);
    // done, active, open, poor (no breakthroughs), blocked, locked (one before it is missing), hidden
    function projectState(t, id) {
      const d = projectOf(id), l = labOf(t), c = insideOf(thing('spp', t, id), t);
      if (id in l.done) return 'done';
      if (l.on.some(x => x.id === id)) return 'active';
      if (d.shown(c) === false) return 'hidden';
      if (d.needs.some(k => !(k in l.done))) return 'locked';
      if (d.ready(c) === false && !W.easy.checks) return 'blocked';
      return id in l.kept || W.easy.free || priceOfProject(t, id).every(([k, n]) => (l.pts[k] || 0) >= n) ? 'open' : 'poor';
    }
    const freeScientists = (t) => scientistsOf(t).filter(id => !isHurt(t, id) && !labOf(t).on.some(x => x.m === id));
    function startProject(t, id, at, man) {
      if (projectState(t, id) !== 'open') return false;
      const d = projectOf(id), l = writeLab(t), places = facilities(t, d.spec).filter(x => roomIn(t, d.spec, x[0]) > 0), s = at ? (places.find(x => x[0] === at) || NONE)[0] : (places[0] || NONE)[0];
      const free = freeScientists(t), who = man && free.includes(man) ? man : free.sort((a, b) => skillIn(t, b, d.spec) - skillIn(t, a, d.spec))[0];
      if (!s || !who) return false;
      if (!(id in l.kept) && !W.easy.free) for (const [k, n] of priceOfProject(t, id)) l.pts[k] = (l.pts[k] || 0) - n;
      const old = l.kept[id] || { d: 0, i: 0, k: 1 };
      delete l.kept[id];
      l.on.push({ id, s, m: who, k: 0, d: 0, i: old.i });
      note('org', T('Özel proje başladı: {0}', plain(projectName(t, id))), { id });
      return true;
    }
    function stopProject(t, id) { const l = writeLab(t), i = l.on.findIndex(x => x.id === id); if (i < 0) return false; l.kept[id] = { i: l.on[i].i }; l.on.splice(i, 1); return true; }
    function deliver(t, out, { id, s, m }) {
      const p = thing('spp', t, id), more = { facility_state: s || 0, facility_province_id: Number(provincesOf(stateOf(s) || NOTHING)[0]) || 0, scientist: m ? thing('man', t, m) : 0 };
      const c = new Ctx(t, t, p, null), l = writeLab(t);
      Object.assign(c.t, more);
      for (const [when, list] of out.gives) if (when(c) !== false) for (const e of list) l.eq[e] = 1;
      if (out.gives.length) { onOffer = null; mights.delete(t); }
      if (out.gear.length) addBoons(t, out.gear, projectName(t, id));
      if (out.units.length) addUnitBoons(t, out.units);
      out.land(c);
      if (s && stateOf(s)) { const x = new Ctx(s, s, p, null); Object.assign(x.t, more); out.state(x); }
      if (m) { const x = new Ctx(thing('man', t, m), thing('man', t, m), p, null); Object.assign(x.t, more); out.man(x); }
    }
    function completeProject(t, id, from = NOTHING) {
      const l = writeLab(t), at = l.on.findIndex(x => x.id === id);
      if ((play.projects || NOTHING)[id] === undefined) { if (Object.keys(play.projects || NOTHING).length) problem(T('Böyle bir özel proje yok: {0}', id)); l.done[id] = W.day; return; }
      if (id in l.done) return;
      if (at >= 0) l.on.splice(at, 1);
      delete l.kept[id];
      l.done[id] = W.day;
      deliver(t, projectOf(id).out, { id, ...from });
      if (t === tag) { note('org', T('Özel proje bitti: {0}', plain(projectName(t, id))), { id }); stops.push({ kind: 'project', id }); }
    }
    function award(t, on, prize, option) {
      const l = writeLab(t);
      (l.won[on.id] || (l.won[on.id] = {}))[prize.id] = W.day;
      deliver(t, option.out, on);
      if (t === tag) note('org', T('Deneme ödülü: {0}', plain(localOf(t, option.key || prize.key))), { id: on.id });
    }
    const prizeNow = (a) => { const p = projectOf(a.p).prizes.find(x => x.id === a.r); return p || null; };
    function choosePrize(t, i, option) {
      const l = writeLab(t), a = l.ask[i], p = a && prizeNow(a);
      if (!a) return false;
      l.ask.splice(i, 1);
      if (p) award(t, a.on, p, p.options.find(o => o.id === option) || p.options.find(o => o.usual) || p.options[0]);
      return true;
    }
    // One prototype is done: perhaps it brings something of its own.
    function prototypeDone(t, on) {
      const d = projectOf(on.id), l = labOf(t), c = insideOf(thing('spp', t, on.id), t, { facility_state: on.s, scientist: thing('man', t, on.m) });
      const list = d.prizes.filter(p => on.i >= p.min && on.i < p.max && !(p.once && (l.won[on.id] || NOTHING)[p.id]) && !l.ask.some(a => a.p === on.id && a.r === p.id) && p.allowed(self(t)) !== false).map(p => [p, Math.max(0, p.w(c) || 0)]);
      let roll = random() * (list.reduce((n, x) => n + x[1], 0) + Math.max(0, d.none(c) || 0));
      for (const [p, w] of list) {
        if (!w || (roll -= w) > 0) continue;
        if (p.options.length > 1 && t === tag && !W.ai) { writeLab(t).ask.push({ p: on.id, r: p.id, on: { id: on.id, s: on.s, m: on.m }, u: W.day + ESTIMATE.choose }); stops.push({ kind: 'prize', id: p.id }); } else award(t, on, p, p.options.find(o => o.usual) || p.options[0]);
        return;
      }
    }
    const projectSpeed = (t, on) => { const d = projectOf(on.id); return Math.max(0.05, 1 + ESTIMATE.bySkill * (skillIn(t, on.m, d.spec) - 1) * Math.max(0, 1 + mod(t, 'scientist_research_bonus_factor')) + mod(t, 'special_project_speed_factor') + mod(t, `${d.spec}_speed_factor`) + mod(t, `${on.id}_speed_factor`)); };
    function gainSkill(t, id, spec, n) {
      const p = writePerson(t, id);
      p.x[spec] = (p.x[spec] || 0) + n * Math.max(0, 1 + mod(t, 'scientist_xp_gain_factor'));
      for (let l = skillIn(t, id, spec); p.x[spec] >= ESTIMATE.skillDays * l && l < ESTIMATE.topSkill; l++) { p.x[spec] -= ESTIMATE.skillDays * l; p.sci = { ...(p.sci || skillsOf(id).of), [spec]: l + 1 }; }
    }
    function projectDay(t) {
      const l = labOf(t);
      if (l === NO_LAB && !Object.keys(play.projects || NOTHING).length) return;
      const free = freeScientists(t).length;
      for (const spec of specs()) {
        const n = facilities(t, spec).reduce((m, x) => m + x[1], 0);
        if (n && (free || l.on.length)) breakThrough(t, spec, n * ESTIMATE.breakDay * Math.max(0, 1 + mod(t, 'breakthrough_progress_factor') + mod(t, 'scientist_breakthrough_bonus_factor')) / ESTIMATE.breakNeed);
      }
      for (const a of [...l.ask]) if (a.u <= W.day) choosePrize(t, l.ask.indexOf(a), '');
      for (const on of [...l.on]) {
        const d = projectOf(on.id);
        if ((stateOf(on.s) || NOTHING).owner !== t || !(country(t).men[on.m])) { stopProject(t, on.id); continue; }
        if (isHurt(t, on.m)) continue;
        const speed = W.easy.tech && t === tag ? 1e6 : projectSpeed(t, on);
        on.d += speed;
        gainSkill(t, on.m, d.spec, 1);
        if (!on.k) { if (on.d < ESTIMATE.setUp) continue; on.k = 1; on.d = 0; if (speed < 1e6) continue; }
        while (on.d >= d.days && on.i < 100) { on.d = speed >= 1e6 ? on.d : on.d - d.days; on.i += d.step; prototypeDone(t, on); }
        if (on.i >= 100) completeProject(t, on.id, { s: on.s, m: on.m });
      }
    }
    const breakThrough = (t, spec, n) => { const l = writeLab(t); l.up[spec] = (l.up[spec] || 0) + n; while (l.up[spec] >= 1 - 1e-9) { l.up[spec] -= 1; l.pts[spec] = (l.pts[spec] || 0) + 1; } if (l.up[spec] < 0) { l.pts[spec] = Math.max(0, (l.pts[spec] || 0) - Math.ceil(-l.up[spec])); l.up[spec] = 0; } };
    function newScientist(t, skills, traits = NONE) {
      const c = country(t);
      let n = 1;
      while (c.men[`scientist_${n}`]) n++;
      c.men[`scientist_${n}`] = 1;
      Object.assign(writePerson(t, `scientist_${n}`), { n: T('Bilim insanı {0}', n), sci: { ...skills }, t: Object.fromEntries(traits.map(x => [x, 0])) });
      return `scientist_${n}`;
    }
    const projectId = (v) => { const to = isList(v) ? null : scopeKey(v); return (c) => { const s = to ? to(c) : null; return partOf(s, 'spp') || (isList(v) ? '' : String(v).replace(/^sp:/, '')); }; };

    /* the intelligence agency */
    const upgradesKnown = new Map();
    const upgradeLevel = (t, id) => ((country(t).spy || NOTHING).up || NOTHING)[id] || 0, upgradeTop = (id) => ((upgradesKnown.get(id) || NOTHING).levels || [1]).length || 1;
    function foundAgency(t, name) { const c = country(t); if (!c.spy || !c.spy.d) { c.spy = { ...c.spy, d: W.day || 1, n: name || (c.spy || NOTHING).n || '', up: {}, job: null }; writeSpy(t); touch(t); if (t === tag) note('org', T('İstihbarat teşkilatı kuruldu')); } }
    function upgradeAgency(t, id) {
      const { spy } = country(t), u = upgradesKnown.get(id);
      if (!u && upgradesKnown.size) problem(T('Böyle bir teşkilat geliştirmesi yok: {0}', id));
      if (!spy || !spy.d) { problem(T('Önce istihbarat teşkilatı kurulmalı.')); return; }
      if (upgradeLevel(t, id) >= upgradeTop(id)) return;
      spy.up[id] = upgradeLevel(t, id) + 1;
      touch(t);
      const step = u && u.levels[spy.up[id] - 1];
      if (step) step.done(self(t));
      if (t === tag) note('org', T('Teşkilat geliştirildi: {0}', plain(localOf(t, id))), { id });
    }
    const spyWorks = (t) => { const { job } = country(t).spy || NOTHING; return job ? (upgradesKnown.get(job.id) || NOTHING).during || NONE : NONE; };
    const spyFactories = (t) => { const { job } = country(t).spy || NOTHING; return job && !spyWorks(t).some(x => x[0] === 'civilian_factory_use') ? ESTIMATE.agencyWorks : 0; };
    const agencyTime = (t) => Math.max(1, Math.round(ESTIMATE.agencyDays * Math.max(0.1, 1 + mod(t, 'agency_upgrade_time'))));
    function agencyDay(t) {
      const { spy } = country(t);
      if (spy && spy.d && !spy.net) writeSpy(t);  // a game that was saved before there were agents
      if (!spy || !spy.job) return;
      if (++spy.job.p < agencyTime(t) && !(W.easy.build && t === tag)) return;
      const { id } = spy.job;
      spy.job = null;
      touch(t);
      if (id) upgradeAgency(t, id); else foundAgency(t, spy.n);
      if (t === tag) stops.push({ kind: 'agency', id });
    }

    /* guests in foreign wars, and agents

       W.vol: [[from, to], ...] volunteers. They are divisions of their host, of templates that say whose they are (by) and
       what they are called at home (was). W.att: [[from, to], ...] attaches. W.agents: the countries that have agents or may
       recruit some. An agent is a person with op: { m: mission, at: where, hide: until when out of action, cap: who holds
       them }. The agency keeps net: { TAG: strength up to 100 }, ops: the operations under way, fin: { 'TAG operation': how
       often }, tok: { TAG: { token: 1 } }, int: { TAG: [civilian, army, navy, air] } what scripts have told, dec: { TAG: 0-1 }
       and key: whose cipher is being worked on. Luck is asked only where there are agents. */
    const GUESTS = { least: RULE('VOLUNTEERS_DIVISIONS_REQUIRED', 30), part: RULE('VOLUNTEERS_PER_COUNTRY_ARMY', 0.05), land: RULE('VOLUNTEERS_PER_TARGET_PROVINCE', 0.05) };
    const ATTACHE = { cost: RULE('BASE_SEND_ATTACHE_COST', 100), works: RULE('BASE_SEND_ATTACHE_CIC_COST', 5), share: 0.04 };
    const guestsIn = (t, by) => { let n = 0; const { tpl } = country(t), all = t === tag ? [country(t).div] : [...Object.values(country(t).arm), ...country(t).mov].map(a => a.d); for (const d of all) for (const k in d) if (tpl[k] && tpl[k].by && (!by || tpl[k].by === by)) n += d[k]; return n; };
    const ownDivisions = (t) => divisionsOf(t) - guestsIn(t);
    const guestLeast = (t) => { const n = mod(t, 'send_volunteer_divisions_required'); return Math.max(0, Math.ceil(Math.abs(n) <= 1 ? GUESTS.least * (1 + n) : GUESTS.least + n)); };
    function guestRoom(from, to) {
      if (!warKnown || !country(to).wars.length || atWar(from, to)) return 0;
      const have = ownDivisions(from);
      if (have < guestLeast(from)) return 0;
      let land = 0;  // where the provinces of a state are not told, it counts as a usual one
      for (const id of heldBy(to)) { const n = stateOf(id).p ? splitOnce(stateOf(id).p).length : 0; land += n > 1 ? n : 12; }
      return Math.max(0, Math.floor(Math.min(have * GUESTS.part, land * GUESTS.land) * Math.max(0, 1 + mod(from, 'send_volunteer_factor')) + mod(from, 'send_volunteer_size') + 1e-9) - guestsIn(to, from));
    }
    function sendGuests(from, to, n) {
      if (n < 1 || from === to || atWar(from, to)) return 0;
      // An army that is not on the map lends some of its divisions: calling it up in peace would weaken it for years.
      const lent = from !== tag && !country(from).on;
      raise(to);
      if (!lent) raise(from);
      const c = country(from), host = country(to), d = lent ? { [usualTemplate(from)]: n } : {}, home = chief(to);
      let left = lent ? 0 : n;
      for (const id of lent ? NONE : Object.keys(c.arm)) {
        if (left <= 0) break;
        const some = split(from, id, left, true);
        for (const k in some) { d[k] = (d[k] || 0) + some[k]; left -= some[k]; }
      }
      if (left === n || !home) return 0;
      strike(from, d);
      const came = {};
      for (const k in d) {
        const name = `${k || T('Tümen')} (${from})`;
        host.tpl[name] = { ...(bodyOf(from, k) || { r: {}, s: {} }), by: from, was: k, ...(lent ? { lent: 1 } : {}) };
        came[name] = d[k];
        if (to === tag) host.div[name] = (host.div[name] || 0) + d[k];
      }
      mights.clear();
      post(to, home, came, 0.8, 1);
      if (!(W.vol || NONE).some(([a, b]) => a === from && b === to)) W.vol = [...(W.vol || NONE), [from, to]];
      note(near(from) || near(to) ? 'war' : 'world', T('{0}, {1} ülkesine {2} gönüllü tümen gönderdi', countryName(from), countryName(to), n - left));
      soon('on_send_volunteers', from, to);
      return n - left;
    }
    function recallGuests(from, to) {
      const host = country(to), back = {}, c = country(from);
      for (const box of [...Object.values(host.arm), ...host.mov]) for (const k in box.d) if ((host.tpl[k] || NOTHING).by === from) { const { was, lent } = host.tpl[k]; if (!lent) back[was] = (back[was] || 0) + box.d[k]; delete box.d[k]; }
      for (const id of Object.keys(host.arm)) if (!sizeOf(host.arm[id])) dropStack(to, id);
      host.mov = host.mov.filter(sizeOf);
      for (const k in host.tpl) if (host.tpl[k].by === from) { delete host.tpl[k]; delete host.div[k]; }
      mights.clear();
      W.vol = (W.vol || NONE).filter(([a, b]) => a !== from || b !== to);
      if (!W.vol.length) delete W.vol;
      const home = exists(from) !== false && chief(from);
      if (!home) return;
      if (from === tag) for (const k in back) c.div[k] = (c.div[k] || 0) + back[k];
      post(from, home, back, 0.5, 1);
      note(near(from) || near(to) ? 'war' : 'world', T('Gönüllüler döndü: {0} - {1}', countryName(from), countryName(to)));
      soon('on_recall_volunteers', from, to);
    }
    // Before an army is taken over or given up: whoever came to help goes home first.
    const guestsLeave = (t) => { for (const [a, b] of [...(W.vol || NONE)]) if (b === t) recallGuests(a, b); };
    const sendAttache = (from, to) => { if (from !== to && !(W.att || NONE).some(([a, b]) => a === from && b === to)) W.att = [...(W.att || NONE), [from, to]]; };
    function recallAttache(from, to) { W.att = (W.att || NONE).filter(([a, b]) => a !== from || b !== to); if (!W.att.length) delete W.att; }
    const attachesFrom = (t) => (W.att || NONE).filter(([a]) => a === t).length;
    function guestsDay() {
      for (const [a, b] of [...(W.vol || NONE)]) {
        const n = guestsIn(b, a);
        // They go home when the war is over, and when their own country joins in.
        if (!n || exists(a) === false || !country(b).wars.length || atWar(a, b) || country(a).wars.some(w => country(b).wars.includes(w))) recallGuests(a, b);
        else if (docs.size) learnFrom(a, 0, 0.01 * n * Math.max(0, 1 + mod(a, 'army_experience_from_volunteers')));
      }
      for (const [a, b] of [...(W.att || NONE)]) {
        if (exists(a) === false || exists(b) === false || atWar(a, b)) recallAttache(a, b);
        else if (docs.size && country(b).wars.length) for (let k = 0; k < 3; k++) learnFrom(a, k, ATTACHE.share);
      }
    }

    // What an agent can be told to do. 1: abroad, 0: at home, 2: in lands that are held of others.
    const MISSIONS = { build_intel_network: 1, quiet_intel_network: 1, boost_ideology: 1, propaganda: 1, control_trade: 1, diplomatic_pressure: 1, counter_intelligence: 0, root_out_resistance: 2 };
    const NO_SPY = Object.freeze({ d: 0, up: NOTHING, net: NOTHING, ops: NONE, fin: NOTHING, tok: NOTHING, int: NOTHING, dec: NOTHING });
    const spyOf = (t) => (peek(t) || NOTHING).spy || NO_SPY;
    function writeSpy(t) {
      const c = country(t), spy = c.spy || (c.spy = { d: 0, n: '', up: {}, job: null });
      for (const k of ['net', 'fin', 'tok', 'int', 'dec']) spy[k] = spy[k] || {};
      if (!spy.ops) spy.ops = [];
      if (!(W.agents || NONE).includes(t)) W.agents = [...(W.agents || NONE), t];
      return spy;
    }
    const isAgent = (t, id) => Boolean(personOf(t, id).op);
    const agentsOf = (t) => ((W.agents || NONE).includes(t) ? peopleIn(t).filter(id => isAgent(t, id)) : NONE);
    const jobOf = (t, id) => (spyOf(t).ops || NONE).find(o => o.men.includes(id));
    const outOfAction = (t, id) => { const { op } = personOf(t, id); return Boolean(op.cap) || (op.hide || 0) > W.day; };
    const agentSlots = (t) => (spyOf(t).d ? Math.max(0, Math.round(1 + mod(t, 'operative_slot'))) : 0);
    const freeAgentSlots = (t) => Math.max(0, agentSlots(t) - agentsOf(t).filter(id => !personOf(t, id).op.cap).length);
    function newAgent(t, name = '', traits = NONE) {
      const c = country(t);
      let n = 1;
      while ((c.chr || NOTHING)[`operative_${n}`]) n++;
      const id = `operative_${n}`;
      writeSpy(t);
      c.men[id] = 1;
      Object.assign(writePerson(t, id), { n: name || T('Ajan {0}', n), t: Object.fromEntries(traits.map(x => [x, 0])), op: { m: '', at: '' } });
      return id;
    }
    const personCalled = (t, id) => personOf(t, id).n || personName(id);
    function dropAgent(t, id) { const o = jobOf(t, id); if (o) { o.men = o.men.filter(x => x !== id); } country(t).men[id] = 0; const p = writePerson(t, id); delete p.op; }
    function killAgent(t, id, by = '') { if (!isAgent(t, id)) return; if (t === tag) note('org', T('Ajan öldü: {0}', personCalled(t, id))); dropAgent(t, id); soon('on_operative_death', t, thing('man', t, id), [by || t]); }
    function catchAgent(t, id, by, spared = false) {
      const p = writePerson(t, id), o = jobOf(t, id);
      if (!p.op || p.op.cap || !by || by === t) return;
      if (o) o.men = o.men.filter(x => x !== id);
      p.op = { m: '', at: '', cap: by };
      if (t === tag || by === tag) note('org', T('Ajan yakalandı: {0} ({1})', personCalled(t, id), countryName(by)));
      soon('on_operative_captured', t, thing('man', t, id), [by]);
      if (!spared && luck() < clamp(0.15 + mod(by, 'operative_death_on_capture_chance'), 0, 1)) killAgent(t, id, by);
    }
    function freeAgent(t, id) { const p = writePerson(t, id); if (p.op && p.op.cap) { p.op = { m: '', at: '', hide: W.day + 14 }; if (t === tag) note('org', T('Ajan serbest: {0}', personCalled(t, id))); } }
    function turnAgent(t, id, by) { if (!isAgent(t, id) || !by || by === t) return; const { n, t: traits } = personOf(t, id); dropAgent(t, id); newAgent(by, n, Object.keys(traits)); if (t === tag || by === tag) note('org', T('Ajan taraf değiştirdi: {0} ({1})', n, countryName(by))); }
    function hideAgent(t, id, days) { const p = writePerson(t, id); if (p.op && !p.op.cap && days > 0) p.op = { ...p.op, hide: Math.max(p.op.hide || 0, W.day + Math.round(days)) }; }
    // Orders: a mission and where, '' for none.
    function orderAgent(t, id, m, at = '') {
      const p = personOf(t, id);
      if (!p.op || p.op.cap || jobOf(t, id) || (m && !(m in MISSIONS))) return false;
      if (MISSIONS[m] === 0) at = t;
      if (m && MISSIONS[m] && (!at || exists(at) === false || (MISSIONS[m] === 1 && at === t))) return false;
      writePerson(t, id).op = { ...p.op, m, at: m ? at : '' };
      return true;
    }
    const watchers = (t) => agentsOf(t).filter(id => { const { op } = personOf(t, id); return op.m === 'counter_intelligence' && !outOfAction(t, id); }).length;
    // How dangerous a country is for foreign agents: 1 where nobody looks for them.
    const danger = (at, t) => Math.max(0, 1 + 0.5 * watchers(at) + mod(at, 'enemy_operative_detection_chance') + mod(at, 'enemy_operative_detection_chance_factor') + mod(at, 'intelligence_agency_defense') * 0.2 + mod(t, 'own_operative_detection_chance') + mod(t, 'own_operative_detection_chance_factor'));
    function spotted(t, id, at) {
      soon('on_operative_on_mission_spotted', t, thing('man', t, id), [at]);
      const r = luck(), caught = 0.25 * Math.max(0, 1 + mod(at, 'enemy_operative_capture_chance_factor') + mod(t, 'own_operative_capture_chance_factor'));
      if (r < caught) { catchAgent(t, id, at); return; }
      const hurt = r > 0.75, k = hurt ? 'harmed' : 'forced_into_hiding';
      hideAgent(t, id, (hurt ? 30 : 12) * Math.max(0.1, 1 + mod(t, `own_operative_${k}_time_factor`) + mod(at, `enemy_operative_${k}_time_factor`)));
      if (t === tag) note('org', hurt ? T('Ajan yaralandı: {0} ({1})', personCalled(t, id), countryName(at)) : T('Ajan saklanıyor: {0} ({1})', personCalled(t, id), countryName(at)));
    }
    // Idle agents of a country that the computer leads: a network where its enemies are, else next door.
    function sendAgents(t) {
      const idle = agentsOf(t).filter(id => !personOf(t, id).op.m && !outOfAction(t, id) && !jobOf(t, id));
      if (!idle.length) return;
      const goals = [...country(t).wars, ...(ground ? bordersOf(t).land : NONE)].filter(x => exists(x) !== false && !allied(t, x));
      for (const id of idle) { const at = goals.find(x => !agentsOf(t).some(y => personOf(t, y).op.at === x)) || goals[0]; if (at) orderAgent(t, id, 'build_intel_network', at); else orderAgent(t, id, 'counter_intelligence'); }
    }
    const likes = (t, x, n) => { const { op } = country(t), r = op[x] || (op[x] = { n: 0, by: [] }); r.n = clamp(round2(r.n + n), -100, 100); };
    function agentDay(t) {
      const c = country(t), spy = writeSpy(t), { net } = spy, busy = new Set();
      if (freeAgentSlots(t) > 0) {
        spy.rec = (spy.rec || 0) + 1;
        if (spy.rec >= ESTIMATE.recruit || (W.easy.build && t === tag)) {
          spy.rec = 0;
          const id = newAgent(t);
          if (t === tag) note('org', T('Yeni ajan: {0}', personCalled(t, id)));
          soon('on_operative_recruited', t, thing('man', t, id)); soon('on_operative_created', t, thing('man', t, id));
        }
      }
      if (t !== tag || W.ai || W.auto.org) sendAgents(t);
      for (const id of agentsOf(t)) {
        const { op } = personOf(t, id);
        if (!op.m || outOfAction(t, id) || jobOf(t, id)) continue;
        const { m, at } = op;
        if (MISSIONS[m] && exists(at) === false) { orderAgent(t, id, ''); continue; }
        if (MISSIONS[m] === 1) busy.add(at);
        const have = net[at] || 0, works = (key) => (0.3 + 0.7 * have / 100) * Math.max(0, 1 + mod(t, `${key}_mission_factor`)) * Math.max(0, 1 + mod(at, 'foreign_subversive_activites'));
        if (m === 'build_intel_network') net[at] = round2(Math.min(100, have + (ESTIMATE.network + mod(t, 'intel_network_gain')) * Math.max(0, 1 + mod(t, 'intel_network_gain_factor')) * (1 - have / 130) / Math.max(0.5, danger(at, t) ** 0.5)));
        else if (m === 'boost_ideology') { if (c.gov) shiftSupport(country(at), c.gov, 0.03 * works('boost_ideology') * Math.max(0, 1 - mod(at, 'drift_defence_factor'))); }
        else if (m === 'propaganda') { const x = country(at); x.ws = clamp(x.ws - 0.0004 * works('propaganda'), 0, 1); x.st = clamp(x.st - 0.0002 * works('propaganda'), 0, 1); }
        else if (m === 'control_trade' || m === 'diplomatic_pressure') likes(at, t, 0.1 * works(m));
        else if (m === 'root_out_resistance') for (const s of heldBy(t)) { const x = stateOf(s); if (x.rst > 0 && (at === t || x.cores.includes(at))) writeState(s).rst = round2(Math.max(0, x.rst - 0.12 * Math.max(0, 1 + mod(t, 'root_out_resistance_effectiveness_factor')))); }
        if (MISSIONS[m] === 1 && m !== 'quiet_intel_network' && luck() < 0.003 * danger(at, t)) spotted(t, id, at);
      }
      for (const x in net) if (!busy.has(x) && !(net[x] = round2(Math.max(0, net[x] - 0.15)))) delete net[x];
      for (const x in spy.int) { const list = spy.int[x] = spy.int[x].map(n => round2(n * 0.995)); if (!list.some(n => n > 0.1)) delete spy.int[x]; }
      if (spy.key) crack(t, spy);
      for (const o of [...spy.ops]) operate(t, spy, o);
    }
    /* ciphers */
    const canCrack = (t) => mod(t, 'crypto_department_enabled') > 0 || (!cryptoKnown && spyOf(t).d > 0);
    const cryptoKnown = Object.values(play.agency || {}).some(x => x.includes('crypto_department_enabled'));
    const cipherOf = (t) => ESTIMATE.cipher * Math.max(0.1, 1 + 0.25 * mod(t, 'crypto_strength') + mod(t, 'encryption') + mod(t, 'encryption_factor'));
    const crackPower = (t) => Math.max(0, (ESTIMATE.crack + mod(t, 'decryption_power')) * Math.max(0, 1 + mod(t, 'decryption_power_factor') + mod(t, 'decryption_factor') + mod(t, 'decryption')));
    function crack(t, spy) {
      const x = spy.key, was = spy.dec[x] || 0;
      if (exists(x) === false || was >= 1) { spy.key = ''; return; }
      if (!canCrack(t)) return;
      learnCipher(t, x, crackPower(t) / cipherOf(x));
    }
    function learnCipher(t, x, n) {
      const spy = writeSpy(t), was = spy.dec[x] || 0, now = spy.dec[x] = clamp(was + n, 0, 1);
      if (was >= 1 || now < 1) return;
      if (spy.key === x) spy.key = '';
      if (t === tag) { note('org', T('Şifre çözüldü: {0}', countryName(x)), { good: 1 }); stops.push({ kind: 'agency', id: '' }); }
      soon('on_fully_decrypted_cipher', t, x);
    }
    /* what is known of others: 0 to 1 */
    const INTEL = ['civilian', 'army', 'navy', 'airforce'];
    function intelOn(t, x, k) {
      if (t === x) return 1;
      const spy = spyOf(t), kind = INTEL[k], broken = (spy.dec || NOTHING)[x] || 0;
      let n = 0.25 * ((spy.net || NOTHING)[x] || 0) + ((spy.int || NOTHING)[x] || EMPTY_INTEL)[k] + 20 * broken * Math.max(0, 1 + (broken ? mod(t, `${kind}_intel_decryption_bonus`) : 0));
      for (const id in (spy.tok || NOTHING)[x] || NOTHING) { const y = tokenOf(id); if (y.source === kind) n += y.gain; }
      return clamp((n * Math.max(0, 1 + mod(t, `${kind}_intel_factor`)) + 10 + mod(x, `${kind}_intel_to_others`) + (allied(t, x) ? 40 : 0)) / 100, 0, 1);
    }
    const EMPTY_INTEL = Object.freeze([0, 0, 0, 0]);
    const tokenOf = once((id) => { const ast = parse((play.tokens || NOTHING)[id] || ''); return { id, name: get(ast, 'name', id), source: String(get(ast, 'intel_source', '')).replace(/_intel$/, ''), gain: Number(get(ast, 'intel_gain', '0')) || 0 }; });
    /* operations */
    const orderOf = (ast) => ({ gear: flat(get(ast, 'equipment', [])), works: Number(get(get(ast, 'civilian_factories', []), 'amount', '0')) || 0, days: Number(get(get(ast, 'civilian_factories', []), 'days', '0')) || 0 });
    const phaseOf = once((id) => { const ast = parse((play.phases || NOTHING)[id] || ''); return { id, name: get(ast, 'name', id), desc: get(ast, 'desc', ''), needs: orderOf(ast), ready: conditions(get(ast, 'requirements', [])) }; });
    const operationOf = once((id) => {
      const ast = parse((play.operations || NOTHING)[id] || ''), num = (k, usual) => { const n = Number(get(ast, k, usual)); return Number.isFinite(n) ? n : usual; }, names = (k) => words(get(ast, k, []));
      const weight = (e) => (isList(e.v) ? Number(get(e.v, 'base', get(e.v, 'factor', '1'))) || 0 : Number(e.v) || 0);
      return {
        id, ast, name: get(ast, 'name', id), desc: get(ast, 'desc', `${id}_desc`), days: num('days', ESTIMATE.operation), net: num('network_strength', 0), men: Math.max(0, num('operatives', 1)), risk: num('risk_chance', 0), luck: num('outcome_extra_chance', 0),
        phases: all(ast, 'phases').filter(e => isList(e.v)).map(e => (e.v.some(x => x.k) ? e.v.filter(x => x.k).map(x => [x.k, weight(x)]) : words(e.v).map(x => [x, 1]))), needs: orderOf(ast),
        tokens: names('awarded_tokens'), wants: names('required_tokens'), riskMods: names('risk_modifiers'), endMods: names('outcome_modifiers'), costMods: names('cost_modifiers'), times: num('cost_multiplier', 1), safe: get(ast, 'prevent_captured_operative_to_die') === 'yes',
        allowed: conditions(get(ast, 'allowed', [])), shown: conditions(get(ast, 'visible', [])), ready: conditions(get(ast, 'available', [])), asks: conditions(get(ast, 'requirements', [])), place: find(ast, 'selection_target_state') ? conditions(get(ast, 'selection_target_state')) : null,
        begin: effects(get(ast, 'on_start', [])), run: effects(get(ast, 'outcome_execute', [])), more: effects(get(ast, 'outcome_extra_execute', [])),
      };
    });
    const plansOf = (t) => Object.keys(play.operations || NOTHING).filter(id => operationOf(id).allowed(self(t)) !== false);
    const underCover = (t, to, st) => new Ctx(t, t, to, null, st ? [st] : NONE);  // FROM is the country, FROM.FROM the state
    const modsNamed = (t, list) => list.reduce((n, k) => n + mod(t, k), 0);
    const placesOfPlan = (d, to) => (d.place ? ownedBy(to).filter(id => d.place(new Ctx(id, id, to, null)) !== false) : NONE);
    const planPrice = (t, d) => d.times * Math.max(0, 1 + mod(t, 'operation_cost') + modsNamed(t, d.costMods));
    // Why an operation cannot be started: '' when it can.
    function planHurdle(t, id, to) {
      const d = operationOf(id), x = underCover(t, to), spy = spyOf(t);
      if (!spy.d) return T('Önce istihbarat teşkilatı kurulmalı.');
      if (!to || to === t || exists(to) === false) return T('Hedef seçilmedi');
      if (d.shown(x) === false || d.ready(x) === false || d.asks(x) === false) return T('Koşullar tutmuyor');
      if (networkOf(t, to) < d.net) return T('Ağ en az {0} olmalı', T('%{0}', num(d.net)));
      if (d.wants.some(k => !((spy.tok || NOTHING)[to] || NOTHING)[k])) return T('Gereken sızıntı yok: {0}', d.wants.map(k => plain(text(tokenOf(k).name) || k)).join(', '));
      if (d.place && !placesOfPlan(d, to).length) return T('Uygun eyalet yok');
      if ((spy.ops || NONE).some(o => o.id === id && o.to === to)) return T('Zaten sürüyor');
      return readyAgents(t, to).length < d.men ? T('{0} ajan gerekiyor', d.men) : '';
    }
    const readyAgents = (t, to) => agentsOf(t).filter(id => !outOfAction(t, id) && !jobOf(t, id)).sort((a, b) => (personOf(t, b).op.at === to) - (personOf(t, a).op.at === to));
    function startOperation(t, id, to, st = 0, free = false) {
      const d = operationOf(id), why = planHurdle(t, id, to);
      if (why && !(free && spyOf(t).d)) return false;
      const spy = writeSpy(t), spots = placesOfPlan(d, to), phases = d.phases.map(list => { const i = pick(list.map(x => x[1])); return i < 0 ? '' : list[i][0]; }).filter(Boolean), gear = {}, times = planPrice(t, d);
      for (const [k, n] of [d.needs, ...phases.map(p => phaseOf(p).needs)].flatMap(x => x.gear)) if (k !== 'civilian_factories') gear[k] = (gear[k] || 0) + Math.ceil(n * times);
      spy.ops.push({ id, to, st: spots.includes(st) ? st : spots[0] || 0, men: readyAgents(t, to).slice(0, d.men), p: 0, on: 0, ph: phases, want: t === tag && !W.easy.build && !free ? gear : {}, ...(free ? { free: 1 } : {}) });
      return true;
    }
    function operate(t, spy, o) {
      const d = operationOf(o.id), x = underCover(t, o.to, o.st), c = country(t), stop = () => { spy.ops = spy.ops.filter(y => y !== o); };
      if (exists(o.to) === false || (d.men && !o.men.length && !o.free)) { stop(); if (t === tag) note('org', T('Operasyon başarısız: {0}', operationName(t, o.id))); return; }
      if (!o.on) {
        for (const k in o.want) { o.want[k] -= takeStock(c, k, Math.min(o.want[k], inStock(c, k))); if (o.want[k] <= 0) delete o.want[k]; }
        if (Object.keys(o.want).length) return;
        o.on = 1;
        d.begin(x);
      }
      o.p += Math.max(0.1, 1 + mod(t, 'intelligence_operation_speed'));
      if (o.p < d.days && !(W.easy.build && t === tag)) return;
      stop();
      spy.fin[`${o.to} ${o.id}`] = (spy.fin[`${o.to} ${o.id}`] || 0) + 1;
      for (const k of d.tokens) (spy.tok[o.to] || (spy.tok[o.to] = {}))[k] = 1;
      d.run(x);
      const extra = d.luck > 0 && luck() < d.luck * Math.max(0, 1 + mod(t, 'operation_outcome') + modsNamed(t, d.endMods));
      if (extra) d.more(x);
      if (d.risk > 0 && o.men.length && luck() < clamp(d.risk * Math.max(0, 1 + modsNamed(t, d.riskMods) + (danger(o.to, t) - 1) * 0.5), 0, 1)) {
        const id = o.men[Math.floor(luck() * o.men.length)];
        soon('on_operative_detected_during_operation', t, thing('man', t, id), [o.to]);
        catchAgent(t, id, o.to, d.safe);
      }
      if (t === tag) { note('org', T('Operasyon bitti: {0} ({1})', operationName(t, o.id), countryName(o.to)), { good: 1 }); stops.push({ kind: 'agency', id: o.id }); }
      soon('on_operation_completed', t, o.to);
    }
    const operationName = (t, id) => plain(text(operationOf(id).name) || localOf(t, id));
    const planWorks = (t) => (spyOf(t).ops || NONE).reduce((n, o) => n + [operationOf(o.id).needs, ...o.ph.map(p => phaseOf(p).needs)].reduce((m, x) => m + (o.on && o.p < x.days ? x.works : 0), 0), 0);
    // The strongest network of a country in a state, and on average in the country: the network is kept for a country as a whole.
    const networkOf = (t, x) => (spyOf(t).net || NOTHING)[x] || 0;
    function abroadDay() { if (W.vol || W.att) guestsDay(); for (const t of W.agents || NONE) if (exists(t) !== false) agentDay(t); }

    /* what a faction wants: goals, rules and its manifest */
    const aims = new Map(), pactRules = new Map(), ruleGroups = new Map(), molds = new Map();
    function partBy(ast) {  // how far a goal is: only plain amounts, no collections
      if (!isList(ast) || !find(ast, 'total_amount') || !find(ast, 'completed_amount')) return isList(ast) ? never : null;
      const whole = number(get(ast, 'total_amount')), some = number(get(ast, 'completed_amount')), range = get(ast, 'range', []), lo = Number(get(range, 'min', '0')), hi = Number(get(range, 'max', '1'));
      return (c) => { const n = valueOf(whole, c), m = valueOf(some, c); return n ? clamp((m / n - lo) / ((hi - lo) || 1), 0, 1) : null; };
    }
    const groupOfRule = (id) => { for (const [g, x] of ruleGroups) if (x.rules.includes(id)) return g; return (pactRules.get(id) || { type: id }).type || id; };
    const pactOf = (t) => W.fac[country(t).fac] || null;
    function goalPart(f, id) {
      const w = aims.get(id), c = self(f.lead);
      if (((f.g || NOTHING)[id] || NOTHING).ok) return 1;
      if (!w) return null;
      if (w.part) return w.part(c);
      const r = w.done ? w.done(c) : false;
      return r === null ? null : r ? 1 : 0;
    }
    function aim(f, id, chosen = true) {
      if (!aims.has(id) && aims.size) problem(T('Böyle bir ittifak hedefi yok: {0}', id));
      f.g = { ...f.g };
      if (f.g[id]) return;
      f.g[id] = { d: W.day, ok: 0 };
      if (chosen && aims.has(id)) aims.get(id).begin(self(f.lead));
    }
    function fulfil(f, id) {
      const w = aims.get(id);
      f.g = { ...f.g, [id]: { d: ((f.g || NOTHING)[id] || { d: W.day }).d, ok: W.day || 1 } };
      if (w) w.end(self(f.lead));
      if (f.in.includes(tag)) { note('org', T('İttifak hedefi tamamlandı: {0}', plain(localOf(f.lead, w ? w.key : id)))); stops.push({ kind: 'goal', id }); }
    }
    function dropWish(f, id, stopped) { if (!(f.g || NOTHING)[id]) return; f.g = { ...f.g }; delete f.g[id]; const w = aims.get(id); if (w) (stopped ? w.stopped : w.leave)(self(f.lead)); }
    function pactDay() {
      for (const name in W.fac) {
        const f = W.fac[name];
        for (const id in f.g || NOTHING) {
          const w = aims.get(id);
          if (!w || f.g[id].ok) continue;
          if (w.stop && w.stop(self(f.lead)) === true) dropWish(f, id, true);
          else if ((w.auto || w.done) && (w.part && w.auto ? w.part(self(f.lead)) >= 1 : w.done && w.done(self(f.lead)) === true)) fulfil(f, id);
        }
      }
    }
    function setRule(f, id) { if (!pactRules.has(id) && pactRules.size) problem(T('Böyle bir ittifak kuralı yok: {0}', id)); f.r = { ...f.r, [groupOfRule(id)]: id }; for (const t of f.in) touch(t); }
    function fromMold(t, v) {
      const id = isList(v) ? get(v, 'template', '') : v, m = molds.get(id), name = isList(v) ? get(v, 'name', m ? m.key : id) : m ? m.key : id;
      if (!m && molds.size) problem(T('Böyle bir ittifak şablonu yok: {0}', id));
      join(t, text(name) || name, t);
      const f = pactOf(t);
      f.tpl = id;
      if (!m) return;
      if (m.manifest) f.man = m.manifest;
      for (const g of m.goals) aim(f, g, false);
      for (const [, g] of ruleGroups) if (g.usual) setRule(f, g.usual);
      for (const r of m.rules) setRule(f, r);
    }

    /* the words of the script language for all of that */
    const inOrg = (read) => (c) => { const id = partOf(c.s, 'mio'); return id ? read(c.s.slice(4, 7), id, c) : null; };
    const onOrg = (act) => (c) => { const id = partOf(c.s, 'mio'); if (id) act(c.s.slice(4, 7), id, c); else problem(T('Bu komut bir sanayi kuruluşunun içinde yazılmalı: mio:AD = { ... }')); };
    const fieldOr = (v, k) => (isList(v) ? get(v, k, '') : v);
    const orgId = (v) => { const to = scopeKey(String(v)); return (c) => partOf(to ? to(c) : null, 'mio') || v; };
    const boxOfThing = (s, write) => {
      const kind = String(s).slice(0, 3), t = String(s).slice(4, 7), id = String(s).slice(8);
      if (typeof s !== 'string' || s.length < 5) return { fl: {}, v: {} };
      if (kind === 'mio') return write ? writeOrg(t, id) : orgBox(t, id);
      if (kind === 'man') return write ? writePerson(t, id) : personOf(t, id);
      const l = write ? writeLab(t) : labOf(t);
      if (write) { l.fl[id] = l.fl[id] || {}; l.v[id] = l.v[id] || {}; }
      return { fl: l.fl[id] || NOTHING, v: l.v[id] || NOTHING };
    };
    const thingName = (s) => { const t = s.slice(4, 7), id = s.slice(8); return s.startsWith('mio') ? ((play.orgs || NOTHING)[id] === undefined ? id : orgName(t, id)) : s.startsWith('man') ? personOf(t, id).n || personName(id) : projectName(t, id); };
    for (const [word, kind] of [['character', 'man'], ['mio', 'mio'], ['project', 'spp']]) {
      const inside = (c) => partOf(c.s, kind);
      TRIGGERS[`has_${word}_flag`] = v => { const f = flagOn(c => boxOfThing(c.s).fl, v); return c => (inside(c) ? f(c) : null); };
      EFFECTS[`set_${word}_flag`] = v => setFlag(c => boxOfThing(c.s, true).fl, v);
      EFFECTS[`clr_${word}_flag`] = v => clearFlag(c => boxOfThing(c.s, true).fl, v);
      EFFECTS[`modify_${word}_flag`] = v => changeFlag(c => boxOfThing(c.s, true).fl, v);
    }
    TRIGGERS.has_unit_leader_flag = TRIGGERS.has_character_flag;
    for (const k of ['set', 'clr', 'modify']) EFFECTS[`${k}_unit_leader_flag`] = EFFECTS[`${k}_character_flag`];
    const many = (kind, list) => (c) => { const t = landlord(c); return t ? list(t).map(id => thing(kind, t, id)) : NONE; }, orNone = (known, list) => (c) => (known(landlord(c)) ? list(c) : null);
    const leadersIn = (test) => orNone(knowsPeople, many('man', t => Object.keys(country(t).gen).filter(id => test(country(t).gen[id]))));
    Object.assign(LISTS, {
      military_industrial_organization: many('mio', t => orgsOf(t).filter(id => orgShown(t, id) !== false)),
      character: orNone(knowsPeople, many('man', peopleIn)), scientist: orNone(knowsPeople, many('man', scientistsOf)), scientists: orNone(knowsPeople, many('man', scientistsOf)),
      active_scientist: orNone(knowsPeople, many('man', t => labOf(t).on.map(x => x.m))), active_scientists: orNone(knowsPeople, many('man', t => labOf(t).on.map(x => x.m))),
      operative: orNone(knowsPeople, many('man', agentsOf)), operatives: orNone(knowsPeople, many('man', agentsOf)), operative_leader: orNone(knowsPeople, many('man', agentsOf)),
      unit_leader: leadersIn(() => true), army_leader: leadersIn(g => g.k === 'land'), navy_leader: leadersIn(g => g.k === 'sea'),
    });
    const haveOrgs = Object.keys(play.orgs || NOTHING).length > 0, haveProjects = Object.keys(play.projects || NOTHING).length > 0;
    Object.assign(TRIGGERS, {
      has_military_industrial_organization: v => { const to = orgId(v); return (c) => { const id = to(c); return (play.orgs || NOTHING)[id] === undefined ? (haveOrgs && play.hasGame ? false : null) : orgsOf(landlord(c)).includes(id); }; },
      is_military_industrial_organization: v => inOrg((t, id) => id === v), has_mio_equipment_type: v => inOrg((t, id) => orgOf(id).kinds.includes(v)), has_mio_research_category: v => inOrg((t, id) => orgOf(id).cats.includes(v)),
      has_mio_number_of_completed_traits: (v, op) => check(op, inOrg((t, id) => Object.keys(orgBox(t, id).t).length), v), has_mio_size: (v, op) => check(op, inOrg((t, id) => orgBox(t, id).z), v),
      has_mio_trait: v => inOrg((t, id) => orgOf(id).traits.has(fieldOr(v, 'trait'))), is_mio_trait_completed: v => inOrg((t, id) => fieldOr(v, 'trait') in orgBox(t, id).t),
      is_mio_trait_available: v => inOrg((t, id) => { const x = orgOf(id).traits.get(fieldOr(v, 'trait')); return Boolean(x) && ['open', 'poor'].includes(traitState(t, id, x)); }),
      has_mio_policy: v => inOrg((t, id) => policiesOf(t, id).includes(v)), has_mio_policy_active: v => inOrg((t, id) => orgBox(t, id).pol === v),
      is_mio_available: v => yesNo(v, inOrg((t, id) => orgReady(t, id))), is_mio_visible: v => yesNo(v, inOrg((t, id) => orgShown(t, id))), is_mio_assigned_to_task: v => yesNo(v, inOrg((t, id) => (t === tag ? tasksOf(id) > 0 : false))),
      has_breakthrough_points: v => { const e = find(v, 'value') || { op: '>', v: '0' }, spec = get(v, 'specialization', ''); return check(e.op === '=' ? '>=' : e.op, c => labOf(landlord(c)).pts[spec] || 0, e.v); },
      has_facility_specialization: v => c => facilities(landlord(c), v).length > 0, has_scientist_specialization: v => c => (knowsPeople(landlord(c)) ? scientistsOf(landlord(c)).some(id => (personOf(landlord(c), id).sci || skillsOf(id).of || NOTHING)[v]) : null),
      is_special_project_completed: v => { const to = projectId(v); return (c) => { const id = to(c), t = landlord(c); return id in labOf(t).done ? true : (play.projects || NOTHING)[id] === undefined && !(haveProjects && play.hasGame) ? null : false; }; },
      is_special_project_being_researched: v => { const to = projectId(v); return c => labOf(landlord(c)).on.some(x => x.id === to(c)); },
      has_scientist_level: v => { const e = find(v, 'level') || { op: '>', v: '0' }, spec = get(v, 'specialization', ''); return check(e.op, ofPerson((t, id) => (isScientist(t, id) ? skillIn(t, id, spec) : 0)), e.v); },
      is_scientist_active: v => yesNo(v, ofPerson((t, id) => labOf(t).on.some(x => x.m === id))), is_active_scientist: v => yesNo(v, ofPerson((t, id) => labOf(t).on.some(x => x.m === id))), is_scientist_injured: v => yesNo(v, ofPerson(isHurt)),
      has_trait: v => { const own = ofPerson((t, id) => traitsOf(t, id).has(v)); return c => (partOf(c.s, 'man') ? own(c) : minded(c, (x, t) => { const l = leaderOf(t); return Boolean(l) && (l.traits || NONE).includes(v); })); },
      is_character: v => ofPerson((t, id) => id === v), is_country_leader: v => yesNo(v, ofPerson((t, id) => (leaderOf(t) || NOTHING).id === id)),
      is_corps_commander: v => yesNo(v, ofPerson((t, id) => { const g = country(t).gen[id]; return Boolean(g) && g.k === 'land' && !g.m; })), is_field_marshal: v => yesNo(v, ofPerson((t, id) => { const g = country(t).gen[id]; return Boolean(g) && g.k === 'land' && g.m > 0; })),
      is_navy_leader: v => yesNo(v, ofPerson((t, id) => (country(t).gen[id] || NOTHING).k === 'sea')), is_army_leader: v => yesNo(v, ofPerson((t, id) => (country(t).gen[id] || NOTHING).k === 'land')), is_unit_leader: v => yesNo(v, ofPerson((t, id) => Boolean(country(t).gen[id]))),
      ...Object.fromEntries([['political_advisor'], ['theorist'], ['army_chief'], ['navy_chief'], ['air_chief'], ['high_command']].map(([k]) => [`is_${k}`, v => yesNo(v, servesAs(k))])),
      has_id: v => ofPerson((t, id) => id === v), can_be_country_leader: v => (v === 'yes' || v === 'no' ? yesNo(v, ofPerson((t, id) => leadsFor(t, id).length > 0)) : c => leadsFor(landlord(c), v).length > 0),
      has_ideology: v => ofPerson((t, id) => leadsFor(t, id).includes(v)), has_ideology_group: v => ofPerson((t, id) => leadsFor(t, id).some(g => groupOf(g) === v)),
      has_advisor_role: v => ofPerson((t, id) => postsOf(id).some(i => i.cat === v)), is_character_slot: v => TRIGGERS.has_advisor_role(v), is_hired_as_advisor: v => TRIGGERS.is_advisor(v),
      advisor_can_be_fired: v => { const slot = isList(v) ? get(v, 'slot', '') : '', r = ofPerson((t, id) => { const list = postsOf(id).filter(i => !slot || i.cat === slot); return list.length > 0 && list.every(i => i.removal >= 0 && !i.stays && !(country(t).firm || NOTHING)[i.id]); }); return v === 'no' ? yesNo(v, r) : r; },
      has_unit_leader: v => c => minded(c, x => Boolean(x.gen[v]) || (Boolean(x.men[v]) && [...all(manAst(v), 'corps_commander'), ...all(manAst(v), 'field_marshal'), ...all(manAst(v), 'navy_leader')].length > 0)),
      is_female: v => yesNo(v, c => (partOf(c.s, 'man') ? ofPerson((t, id) => get(manAst(id), 'gender') === 'female' || get(manAst(id), 'female') === 'yes')(c) : false)),
      has_completed_goal: v => TRIGGERS.has_completed_faction_goal(v), has_license: v => { const from = isList(v) && find(v, 'from') ? toTag(get(v, 'from')) : null, kind = isList(v) ? get(v, 'archetype', get(v, 'equipment', '')) : ''; return c => minded(c, x => Object.keys(x.lic || NOTHING).some(id => (!from || x.lic[id] === from(c)) && (!kind || isKind(id, isList(kind) ? get(kind, 'type', '') : kind)))); },
      has_any_license: v => yesNo(v, c => minded(c, x => Object.keys(x.lic || NOTHING).length > 0)), is_licensing_to: v => { const t = toTag(isList(v) ? get(v, 'target', '') : v); return c => Object.values((peek(t(c)) || NOTHING).lic || NOTHING).includes(landlord(c)); },
      is_licensing_any_to: v => TRIGGERS.is_licensing_to(v),
      is_advisor: v => yesNo(v, ofPerson((t, id) => postsOf(id).some(i => i.id in country(t).ideas))), skill: (v, op) => check(op, ofPerson((t, id) => (country(t).gen[id] || { s: 0 }).s), v), has_skill_level: (v, op) => check(op, ofPerson((t, id) => (country(t).gen[id] || { s: 0 }).s), v),
      has_intelligence_agency: v => yesNo(v, c => Boolean((here(c).spy || NOTHING).d)), agency_upgrade_number: (v, op) => check(op, c => Object.values((here(c).spy || NOTHING).up || NOTHING).reduce((n, x) => n + x, 0), v), has_done_agency_upgrade: v => c => upgradeLevel(landlord(c), v) >= upgradeTop(v),
      has_faction_goal: v => c => { const f = pactOf(landlord(c)); return Boolean(f && (f.g || NOTHING)[v]); }, has_completed_faction_goal: v => c => { const f = pactOf(landlord(c)); return Boolean(f && ((f.g || NOTHING)[v] || NOTHING).ok); },
      faction_goal_fulfillment: v => { const tests = v.filter(e => e.k === 'value').map(e => check(e.op, (c) => { const f = pactOf(landlord(c)); return f ? goalPart(f, get(v, 'goal', '')) : 0; }, e.v)); return (c) => { let r = true; for (const t of tests) { const x = t(c); if (x === false) return false; if (x === null) r = null; } return r; }; },
      faction_manifest_fulfillment: (v, op) => check(op, (c) => { const f = pactOf(landlord(c)); return f && f.man ? goalPart(f, f.man) : 0; }, v), has_faction_template: v => c => (pactOf(landlord(c)) || NOTHING).tpl === v,
      faction_influence_ratio: (v, op) => check(op, c => { const inf = (pactOf(landlord(c)) || NOTHING).inf || NOTHING, all = Object.values(inf).reduce((a, b) => a + b, 0); return all ? (inf[landlord(c)] || 0) / all : 0; }, v),
      faction_influence_rank: (v, op) => check(op, c => { const f = pactOf(landlord(c)), inf = (f || NOTHING).inf || NOTHING; return f ? 1 + f.in.filter(t => (inf[t] || 0) > (inf[landlord(c)] || 0)).length : 0; }, v),
      faction_influence_score: (v, op) => check(op, c => ((pactOf(landlord(c)) || NOTHING).inf || NOTHING)[landlord(c)] || 0, v), faction_power_projection: (v, op) => check(op, c => (pactOf(landlord(c)) || NOTHING).pow || 0, v), has_active_rule: v => c => Object.values((pactOf(landlord(c)) || NOTHING).r || NOTHING).includes(v),
    });
    /* agents, networks, operations, volunteers and attaches */
    const agentIn = (v) => {  // [country, agent]: the one named in the command, else the one whose scope this is
      const e = isList(v) ? get(v, 'operative') : v === 'yes' || v === '' ? undefined : v, to = e === undefined ? null : scopeKey(e);
      return (c) => { const s = to ? to(c) : c.s, id = partOf(s, 'man'); return id ? [s.slice(4, 7), id] : null; };
    };
    const toAgent = (v, act, by = '') => { const w = agentIn(v), t = by && isList(v) && find(v, by) ? toTag(get(v, by)) : landlord; return (c) => { const p = w(c); if (p && isAgent(p[0], p[1])) act(p[0], p[1], t(c), c); else problem(T('Bu komut bir ajanın içinde yazılmalı veya bir ajanı göstermeli.')); }; };
    const agent = (read) => ofPerson((t, id) => (isAgent(t, id) ? read(t, id, personOf(t, id).op) : false));
    const intelTests = (v, read) => { const t = toTag(get(v, 'target', '')), tests = INTEL.map((k, i) => [i, find(v, `${k}_intel`)]).filter(x => x[1]).map(([i, e]) => check(e.op === '=' ? '>=' : e.op, c => read(c, t(c), i), e.v)); return (c) => { if (!t(c)) return null; return tests.every(x => x(c) === true); }; };
    const planned = (v, test) => { const t = toTag(get(v, 'target', '')), id = get(v, 'operation', ''); return c => (spyOf(landlord(c)).ops || NONE).some(o => (!t(c) || o.to === t(c)) && (!id || o.id === id) && test(o)); };
    const spied = (v, read) => (v === 'yes' || v === 'no' ? yesNo(v, c => read(spyOf(landlord(c)), '')) : (() => { const t = toTag(v); return c => read(spyOf(landlord(c)), t(c)); })());
    Object.assign(TRIGGERS, {
      has_volunteers_amount_from: v => { const t = toTag(get(v, 'tag', '')); return sized(v, 'count', c => guestsIn(landlord(c), t(c))); }, has_volunteers: v => yesNo(v, c => guestsIn(landlord(c)) > 0), num_volunteers: (v, op) => check(op, c => guestsIn(landlord(c)), v),
      has_attache: v => yesNo(v, c => (W.att || NONE).some(x => x[1] === landlord(c))), has_attache_from: v => { const t = toTag(v); return c => (W.att || NONE).some(x => x[0] === t(c) && x[1] === landlord(c)); },
      is_operative: v => yesNo(v, ofPerson(isAgent)), is_operative_captured: v => yesNo(v, agent((t, id, op) => Boolean(op.cap))), operative_leader_mission: v => agent((t, id, op) => (v === 'no_mission' ? !op.m : op.m === v)), operative_leader_operation: v => agent((t, id) => (jobOf(t, id) || NOTHING).id === v),
      num_of_operatives: (v, op) => check(op, c => agentsOf(landlord(c)).length, v), num_operative_slots: (v, op) => check(op, c => agentSlots(landlord(c)), v), num_free_operative_slots: (v, op) => check(op, c => freeAgentSlots(landlord(c)), v),
      has_captured_operative: (v) => { const t = v === 'yes' || v === 'no' ? null : toTag(v), any = c => (W.agents || NONE).some(x => (!t || x === t(c)) && agentsOf(x).some(id => personOf(x, id).op.cap === landlord(c))); return t ? any : yesNo(v, any); },
      network_strength: v => { const t = toTag(get(v, 'target', '')), s = find(v, 'state') ? who(get(v, 'state')) : null; return sized(v, 'value', c => networkOf(landlord(c), s ? holder(Number(s(c))) : t(c))); },
      network_national_coverage: v => { const t = toTag(get(v, 'target', '')); return sized(v, 'value', c => networkOf(landlord(c), t(c)) / 100); },
      intel_level_over: v => intelTests(v, (c, x, i) => intelOn(landlord(c), x, i)), compare_intel_with: v => { const t = toTag(get(v, 'target', '')), tests = INTEL.map((k, i) => [i, find(v, `${k}_intel`)]).filter(x => x[1]).map(([i, e]) => check(e.op, c => intelOn(landlord(c), t(c), i) - intelOn(t(c), landlord(c), i), e.v)); return c => (t(c) ? tests.every(x => x(c) === true) : null); },
      decryption_progress: v => { const t = toTag(get(v, 'target', '')); return sized(v, 'value', c => (spyOf(landlord(c)).dec || NOTHING)[t(c)] || 0); }, is_decrypting: v => spied(v, (s, x) => (x ? s.key === x : Boolean(s.key))),
      is_fully_decrypted: v => spied(v, (s, x) => (x ? (s.dec || NOTHING)[x] >= 1 : Object.values(s.dec || NOTHING).some(n => n >= 1))), is_active_decryption_bonuses_enabled: v => TRIGGERS.is_fully_decrypted(v), is_cryptology_department_active: v => yesNo(v, c => canCrack(landlord(c))),
      has_operation_token: v => { const t = toTag(get(v, 'tag', '')), id = get(v, 'token', ''); return c => Boolean(((spyOf(landlord(c)).tok || NOTHING)[t(c)] || NOTHING)[id]); },
      num_finished_operations: v => { const t = toTag(get(v, 'target', '')), id = get(v, 'operation', ''); return sized(v, 'value', (c) => { const { fin = NOTHING } = spyOf(landlord(c)); let n = 0; for (const k in fin) if ((!t(c) || k.startsWith(`${t(c)} `)) && (!id || k.slice(4) === id)) n += fin[k]; return n; }); },
      is_preparing_operation: v => planned(v, o => !o.on), is_running_operation: v => planned(v, o => Boolean(o.on)), has_finished_collecting_for_operation: v => planned(v, o => Boolean(o.on)),
    });
    Object.assign(EFFECTS, {
      create_operative_leader: v => { const name = get(v, 'name', ''), traits = words(get(v, 'traits', [])); return (c) => { const t = landlord(c), id = newAgent(t, text(name) || name, traits); soon('on_operative_created', t, thing('man', t, id)); }; },
      capture_operative: v => toAgent(v, (t, id, by) => catchAgent(t, id, by, get(isList(v) ? v : NONE, 'ignore_death_chance') === 'yes'), 'captured_by'), kill_operative: v => toAgent(v, (t, id, by) => killAgent(t, id, by), 'killed_by'), free_operative: v => toAgent(v, (t, id) => freeAgent(t, id)),
      turn_operative: v => toAgent(v, (t, id, by) => turnAgent(t, id, by), 'turned_by'), harm_operative_leader: v => { const n = number(v); return toAgent('', (t, id, by, c) => hideAgent(t, id, amountIn(n, c))); }, force_operative_leader_into_hiding: v => EFFECTS.harm_operative_leader(v),
      free_random_operative: v => { const by = find(v, 'captured_by') ? toTag(get(v, 'captured_by')) : null, every = get(v, 'all') === 'yes'; return (c) => { const t = landlord(c), list = agentsOf(t).filter(id => { const { cap } = personOf(t, id).op; return cap && (!by || cap === by(c)); }); for (const id of every ? list : list.length ? [list[Math.floor(luck() * list.length)]] : NONE) freeAgent(t, id); }; },
      add_operation_token: v => { const t = toTag(get(v, 'tag', '')), id = get(v, 'token', ''); return (c) => { const x = t(c), { tok } = writeSpy(landlord(c)); if (x) (tok[x] || (tok[x] = {}))[id] = 1; }; },
      remove_operation_token: v => { const t = toTag(get(v, 'tag', '')), id = get(v, 'token', ''); return (c) => { const { tok } = writeSpy(landlord(c)); if (tok[t(c)]) delete tok[t(c)][id]; }; },
      add_decryption: v => { const t = toTag(get(v, 'target', '')), some = number(get(v, 'amount', '0')), part = number(get(v, 'ratio', '0')); return (c) => { const x = t(c); if (x) learnCipher(landlord(c), x, amountIn(some, c) / cipherOf(x) + amountIn(part, c)); }; },
      add_intel: v => { const t = toTag(get(v, 'target', '')), list = INTEL.map(k => number(get(v, `${k}_intel`, '0'))); return (c) => { const x = t(c), { int } = writeSpy(landlord(c)); if (x) int[x] = list.map((n, i) => Math.max(0, round2((int[x] || EMPTY_INTEL)[i] + amountIn(n, c)))); }; },
      recall_volunteers_from: v => { const t = toTag(v); return (c) => { if (t(c)) recallGuests(landlord(c), t(c)); }; }, recall_attache: v => { const t = toTag(v); return (c) => { if (t(c)) recallAttache(landlord(c), t(c)); }; },
      operative_leader_event: v => EFFECTS.unit_leader_event(v),
    });
    const manAst = (id) => parse(play.characters[id] || '');
    // The ideologies that somebody can lead the country with.
    const leadsFor = (t, id) => [...all(manAst(id), 'country_leader').map(e => get(e.v, 'ideology', '')), ...Object.values(country(t).leads).filter(l => l.id === id && l.ideology).map(l => l.ideology)];
    const amountOf = (v) => number(isList(v) ? get(v, 'value', '0') : v), amountIn = (n, c) => valueOf(n, c) || 0;
    const weighs = (t) => Math.max(0, 1 + mod(t, 'faction_influence_contribution_factor') + (country(t).lord ? mod(t, 'faction_subject_contribution_gain') : 0));  // how much what a member does counts
    const toFaction = (act) => (c) => { const f = pactOf(landlord(c)); if (f) act(f, c); else problem(T('Ülke bir ittifakta değil.')); };
    const learnField = (v, act) => { const n = number(get(v, 'level', get(v, 'experience', '1'))), spec = get(v, 'specialization', ''); return toPerson(v, (t, id, c) => { for (const k of fieldsOf(spec)) act(t, id, k, amountIn(n, c)); }); };
    Object.assign(EFFECTS, {
      ...Object.fromEntries(Object.keys(ORG_STATS).flatMap(k => [[`set_mio_${k}`, 0], [`add_mio_${k}`, 1]].map(([name, add]) => [name, (v) => {
        const n = number(v);
        return onOrg((t, id, c) => { const b = writeOrg(t, id), now = b.b[k] ?? ORG_STATS[k][0](orgOf(id)), x = amountIn(n, c); b.b[k] = Math.max(0, !add ? x : ORG_STATS[k][2] ? now * (1 + x) : now + x); worked = null; });
      }]))),
      add_mio_funds: v => { const n = number(v); return onOrg((t, id, c) => fund(t, id, amountIn(n, c))); }, set_mio_funds: v => { const n = number(v); return onOrg((t, id, c) => { writeOrg(t, id).f = 0; fund(t, id, amountIn(n, c)); }); },
      add_mio_size: v => { const n = number(v); return onOrg((t, id, c) => { writeOrg(t, id).z += Math.max(0, Math.round(amountIn(n, c))); }); },
      complete_mio_trait: v => onOrg((t, id) => { completeTrait(t, id, fieldOr(v, 'trait'), true); }), set_mio_name_key: v => onOrg((t, id) => { writeOrg(t, id).b.name = v; }), set_mio_icon: () => onOrg(() => {}),
      ...Object.fromEntries([['cost', 'cost'], ['cooldown', 'wait']].flatMap(([word, k]) => [['set', 0], ['add', 1]].map(([how, add]) => [`${how}_mio_policy_${word}`, (v) => {
        const id = get(v, 'policy', ''), n = number(get(v, 'value', '0'));
        return (c) => { const x = here(c), now = policyChange(landlord(c), id, k) ?? ((play.orgPolicies || NOTHING)[id] === undefined ? 0 : policyOf(id)[k]); x.pol2 = { ...x.pol2, [`${id}@${k}`]: Math.max(0, (add ? now : 0) + amountIn(n, c)) }; };
      }]))),
      add_equipment_bonus: v => { const lines = boonLines(get(v, 'bonus', [])), p = get(v, 'project'), to = p ? projectId(p) : null; return (c) => addBoons(landlord(c), lines, to ? projectName(landlord(c), to(c)) : localOf(landlord(c), get(v, 'name', T('Komut')))); },
      add_unit_bonus: v => { const lines = boonLines(v); return c => addUnitBoons(landlord(c), lines); },
      add_breakthrough_points: v => { const n = amountOf(v), spec = get(v, 'specialization', 'all'); return (c) => { const l = writeLab(landlord(c)); for (const k of fieldsOf(spec)) l.pts[k] = Math.max(0, (l.pts[k] || 0) + amountIn(n, c)); }; },
      add_breakthrough_progress: v => { const n = amountOf(v), spec = get(v, 'specialization', 'all'); return (c) => { for (const k of fieldsOf(spec)) breakThrough(landlord(c), k, amountIn(n, c)); }; },
      complete_special_project: v => { const to = projectId(isList(v) ? get(v, 'project', '') : v), man = isList(v) && find(v, 'scientist') ? scopeKey(get(v, 'scientist')) : null, at = isList(v) && find(v, 'state') ? who(get(v, 'state')) : null; return (c) => { const id = to(c); if (id) completeProject(landlord(c), id, { s: at ? at(c) : 0, m: man ? partOf(man(c), 'man') : '' }); }; },
      complete_prototype_reward_option: v => (c) => {
        const id = partOf(c.s, 'spp'), p = id && (play.projects || NOTHING)[id] !== undefined ? projectOf(id).prizes.find(x => x.id === get(v, 'prototype_reward')) || ((play.rewards || NOTHING)[get(v, 'prototype_reward')] === undefined ? null : genericPrize(get(v, 'prototype_reward'))) : null, t = landlord(c);
        if (!p) { problem(T('Böyle bir deneme ödülü yok: {0}', get(v, 'prototype_reward', ''))); return; }
        if (p.once && (labOf(t).won[id] || NOTHING)[p.id]) return;
        const on = labOf(t).on.find(x => x.id === id) || { id };
        award(t, on, p, p.options.find(o => o.id === get(v, 'prototype_reward_option', get(v, 'prototyp_reward_option'))) || p.options.find(o => o.usual) || p.options[0]);
      },
      add_project_progress_ratio: v => { const n = number(v); return (c) => { const id = partOf(c.s, 'spp'), on = labOf(landlord(c)).on.find(x => x.id === id); if (on) on.i = clamp(on.i + amountIn(n, c) * 100, 0, 100); }; },
      add_trait: v => toPerson(v, (t, id) => giveTrait(t, id, fieldOr(v, 'trait'))), remove_trait: v => toPerson(v, (t, id) => takeTrait(t, id, fieldOr(v, 'trait'))),
      add_unit_leader_trait: v => toPerson(v, (t, id) => giveTrait(t, id, fieldOr(v, 'trait'))), add_corps_commander_trait: v => toPerson(v, (t, id) => giveTrait(t, id, fieldOr(v, 'trait'))), remove_unit_leader_trait: v => toPerson(v, (t, id) => takeTrait(t, id, fieldOr(v, 'trait'))),
      add_timed_unit_leader_trait: v => toPerson(v, (t, id) => giveTrait(t, id, fieldOr(v, 'trait'), Number(get(v, 'days', '0')) || 0)), add_random_trait: v => toPerson(NONE, (t, id) => { const list = words(v).filter(x => typeof x === 'string'); if (list.length) giveTrait(t, id, list[Math.floor(random() * list.length)]); }),
      replace_unit_leader_trait: v => toPerson(NONE, (t, id) => { takeTrait(t, id, get(v, 'trait', '')); giveTrait(t, id, get(v, 'replace', get(v, 'replacement', ''))); }),
      add_skill_level: v => toPerson(NONE, (t, id) => { const g = country(t).gen[id]; if (g) { g.s = clamp(g.s + (Number(v) || 0), 1, TOP_SKILL); leads.clear(); } }), gain_xp: v => toPerson(NONE, (t, id) => { const g = country(t).gen[id]; if (g) g.x += Number(v) || 0; }),
      retire: () => toPerson(NONE, (t, id) => { EFFECTS.retire_character(id)(self(t)); }), set_character_name: v => toPerson(v, (t, id) => { writePerson(t, id).n = text(fieldOr(v, 'name')) || fieldOr(v, 'name'); }),
      retire_scientist: () => toPerson(NONE, (t, id) => { writePerson(t, id).out = 1; }), remove_scientist_role: v => toPerson(v, (t, id) => { writePerson(t, id).out = 1; }),
      add_scientist_role: v => { const role = get(v, 'scientist', []), sci = Object.fromEntries(flat(get(role, 'skills', []))), traits = words(get(role, 'traits', [])); return toPerson(v, (t, id) => { const p = writePerson(t, id); delete p.out; p.sci = { ...sci }; country(t).men[id] = 1; for (const x of traits) p.t[x] = 0; }); },
      add_scientist_trait: v => toPerson(NONE, (t, id) => giveTrait(t, id, v)), add_scientist_level: v => learnField(v, (t, id, k, n) => { const p = writePerson(t, id); p.sci = { ...(p.sci || skillsOf(id).of), [k]: Math.max(1, skillIn(t, id, k) + n) }; }), add_scientist_xp: v => learnField(v, gainSkill),
      injure_scientist_for_days: v => { const n = number(v); return toPerson(NONE, (t, id, c) => { writePerson(t, id).hurt = W.day + amountIn(n, c); }); },
      generate_scientist_character: v => { const skills = isList(v) ? Object.fromEntries(flat(get(v, 'skills', []))) : {}, traits = isList(v) ? words(get(v, 'traits', [])) : NONE; return (c) => { newScientist(landlord(c), skills, traits); }; },
      create_intelligence_agency: v => c => foundAgency(landlord(c), isList(v) ? text(get(v, 'name', '')) || get(v, 'name', '') : ''), upgrade_intelligence_agency: v => c => upgradeAgency(landlord(c), v), set_agency_upgrade: v => c => upgradeAgency(landlord(c), fieldOr(v, 'upgrade')),
      create_faction_from_template: v => c => fromMold(landlord(c), v), add_faction_goal: v => toFaction(f => aim(f, v)), faction_add_goal: v => toFaction(f => aim(f, v)), remove_faction_goal: v => toFaction(f => dropWish(f, v)), faction_remove_goal: v => toFaction(f => dropWish(f, v)),
      complete_faction_goal: v => toFaction((f) => { if (!((f.g || NOTHING)[v] || NOTHING).ok) fulfil(f, v); }), set_faction_manifest: v => toFaction((f) => { if (!aims.has(v) && aims.size) problem(T('Böyle bir ittifak hedefi yok: {0}', v)); f.man = v; }), set_faction_rule: v => toFaction(f => setRule(f, v)),
      add_faction_initiative: v => { const n = number(v); return toFaction((f, c) => { f.ini = Math.max(0, (f.ini || 0) + amountIn(n, c)); }); }, add_faction_power_projection: v => { const n = number(v); return toFaction((f, c) => { f.pow = Math.max(0, (f.pow || 0) + amountIn(n, c)); }); },
      add_faction_influence_score: v => { const n = number(v); return toFaction((f, c) => { const t = landlord(c), some = amountIn(n, c); f.inf = { ...f.inf, [t]: Math.max(0, ((f.inf || NOTHING)[t] || 0) + (some > 0 ? some * weighs(t) : some)) }; }); },
      add_faction_influence_ratio: v => { const n = number(v); return toFaction((f, c) => { const t = landlord(c), total = Object.values(f.inf || NOTHING).reduce((a, b) => a + b, 0); f.inf = { ...f.inf, [t]: Math.max(0, ((f.inf || NOTHING)[t] || 0) + total * amountIn(n, c)) }; }); },
      add_faction_goal_slot: v => { const n = amountOf(v), k = get(v, 'category', ''); return toFaction((f, c) => { f.room = { ...f.room, [k]: ((f.room || NOTHING)[k] || 0) + amountIn(n, c) }; }); }, set_faction_upgrade: v => toFaction((f, c) => { f.mem = { ...f.mem, [landlord(c)]: v }; }), set_faction_member_upgrade_min: v => toFaction((f) => { f.least = fieldOr(v, 'upgrade'); }),
    });
    // Read only now: conditions are put together as they are read, and need the words above.
    for (const [branch, body] of Object.entries(play.agency || NOTHING)) for (const e of parse(body)) {
      if (!isList(e.v)) continue;
      upgradesKnown.set(e.k, { id: e.k, branch, shown: yesUnless(e.v, 'visible'), ready: yesUnless(e.v, 'available'), during: flat(get(e.v, 'modifiers_during_progress', [])), pic: get(e.v, 'picture', ''), ast: e.v,
        levels: all(e.v, 'level').map(l => ({ ast: l.v, mods: all(l.v, 'modifier').flatMap(m => numbers(m.v)), done: effects(get(l.v, 'complete_effect', [])) })) });
    }
    for (const [id, body] of Object.entries(play.alliances || NOTHING)) {
      const ast = parse(body), has = (...keys) => keys.some(k => find(ast, k));
      if (has('manifest', 'goals', 'default_rules', 'can_leader_join_other_factions')) molds.set(id, { id, ast, key: get(ast, 'name', id), manifest: get(ast, 'manifest', ''), goals: words(get(ast, 'goals', [])), rules: words(get(ast, 'default_rules', [])) });
      else if (has('default_rule', 'rules')) ruleGroups.set(id, { usual: get(ast, 'default_rule', ''), rules: get(ast, 'rules', []).map(e => e.k || e.v) });
      else if (has('completed', 'complete_effect', 'category', 'progress', 'ratio_progress', 'select_effect')) aims.set(id, { id, ast, key: get(ast, 'name', id), desc: get(ast, 'description', `${id}_desc`), kind: get(ast, 'category', ''), shown: yesUnless(ast, 'visible'), ready: yesUnless(ast, 'available'),
        done: find(ast, 'completed') && get(ast, 'completed', []).length ? conditions(get(ast, 'completed', [])) : null, end: effects(get(ast, 'complete_effect', [])), stop: find(ast, 'cancel') ? conditions(get(ast, 'cancel', [])) : null, stopped: effects(get(ast, 'cancel_effect', [])),
        begin: effects(get(ast, 'select_effect', [])), leave: effects(get(ast, 'remove_effect', [])), auto: get(ast, 'auto_complete') === 'yes', part: partBy(get(ast, 'ratio_progress')) });
      else if (has('type')) pactRules.set(id, { id, ast, key: get(ast, 'name', id), type: get(ast, 'type', ''), mods: all(ast, 'modifier').flatMap(m => numbers(m.v)) });
    }

    /* ----- events */

    const events = new Map();
    for (const ev of data.events || []) events.set(ev.id, ev);
    const eventCache = new Map();
    function eventOf(id) {
      let e = eventCache.get(id);
      if (e !== undefined) return e;
      const ev = events.get(id);
      if (!ev) { eventCache.set(id, null); return null; }
      const outer = origin;
      origin = `event:${id}`;
      const ast = parse((ev.extra || []).join('\n'));
      e = {
        id, type: ev.type, title: ev.title || '', desc: ev.desc || '', picture: ev.picture || '', once: Boolean(ev.fireOnlyOnce),
        when: conditions(get(ast, 'trigger', [])), asks: get(ast, 'trigger', NONE), now: effects(get(ast, 'immediate', [])), after: effects(get(ast, 'after', [])),
        hidden: get(ast, 'hidden') === 'yes', major: get(ast, 'major') === 'yes', toSender: get(ast, 'fire_for_sender') !== 'no', seenBy: find(ast, 'show_major') ? conditions(get(ast, 'show_major', [])) : null, super: SUPER.test(`${id} ${ev.picture || ''} ${ev.titleKey || ''}`),
        titles: all(ast, 'title'), descs: all(ast, 'desc'),
        mean: ev.isTriggeredOnly ? null : weight(get(ast, 'mean_time_to_happen', undefined), 1),
        options: (ev.options || []).map((o) => {
          const body = parse(o.effect);
          return {
            label: o.label || (o.key ? text(o.key) || o.key : ''), names: all(body, 'name'), when: conditions(get(body, 'trigger', [])),
            ai: weight(get(body, 'ai_chance', undefined), 1), ast: without(body, 'ai_chance', 'trigger', 'name', 'original_recipient_only', 'highlight'),
          };
        }),
      };
      for (const o of e.options) o.run = effects(o.ast);
      origin = outer;
      eventCache.set(id, e);
      return e;
    }
    const selfFiring = [...events.keys()].filter(id => !events.get(id).isTriggeredOnly).map(id => [id, events.get(id).file ? namedIn(events.get(id)) : NONE]);
    function namedIn(ev) {  // the countries that its trigger asks for
      const e = find(parse((ev.extra || []).join(' ')), 'trigger'), text = e ? source(e) : '';
      return /\bNOT\b/.test(text) ? NONE : [...text.matchAll(/\b(?:original_)?tag = ([A-Z][A-Z0-9]{2})\b/g)].map(m => m[1]);
    }
    const naturalOf = once(t => selfFiring.filter(([, named]) => !named.length || named.includes(t)).map(([id]) => id));
    const natural = naturalOf(tag);
    const variant = (list, or, c) => {
      for (const e of list) {
        if (!isList(e.v)) return text(e.v, c) || e.v;
        if (conditions(get(e.v, 'trigger', []))(c) === true) return text(get(e.v, 'text', ''), c) || get(e.v, 'text', '');
      }
      return or;
    };

    function fireLater(v) {
      const id = isList(v) ? get(v, 'id', '') : v;
      const n = (k) => (isList(v) ? number(get(v, k, '0')) : 0);
      const days = n('days'), hours = n('hours'), rd = n('random_days'), rh = n('random_hours'), rand = n('random');
      return (c) => {
        const wait = (valueOf(days, c) || 0) * 24 + (valueOf(hours, c) || 0)
          + Math.floor(random() * ((valueOf(rd, c) || 0) * 24 + (valueOf(rh, c) || 0) + (valueOf(rand, c) || 0) + (rd || rh || rand ? 1 : 0)));
        const job = { id, to: landlord(c), from: c.r, ...(c.f !== c.r || c.more.length ? { more: [c.f, ...c.more].slice(0, 4) } : {}), ...(c.o.tg ? { tg: { ...c.o.tg } } : {}), at: W.day * 24 + W.hour + wait };
        if (trail !== null) setCause(job, causeNow());
        if (wait <= 0) { fire(job); return; }
        let i = W.q.length;
        while (i > 0 && W.q[i - 1].at > job.at) i--;
        W.q.splice(i, 0, job);
      };
    }
    // Targets that were saved go along to the events that are sent from there, and to nobody else.
    // Countries that somebody plays: the one of the game, and others for what needs several players. The computer runs these
    // on, but their windows, decisions and events wait for a person.
    const byHand = (t) => !W.ai && (t === tag || Boolean(W.men && W.men.includes(t)));
    const eventContext = (job) => { const c = new Ctx(job.to, job.to, job.from, null, job.more); if (job.tg) c.tg = { ...job.tg }; return c; };
    let shownOn = -1;
    const shown = new Set();  // super events of the day: one that goes to every country is shown once
    // Events that the mod calls, but that are not its own or were switched off: they are named once, and do not happen.
    const outside = new Set([...(play.left || NOTHING).events || NONE, ...(play.left || NOTHING).decisions || NONE]), passed = new Map();
    function passOver(id, decision = false) {
      if (!passed.has(id) && W.running) note('skip', decision ? T('Modunun dışında kalan karar atlandı: {0}', id) : T('Modunun dışında kalan event atlandı: {0}', id));
      passed.set(id, (passed.get(id) || 0) + 1);
    }
    function fire(job) {
      const { id, to } = job;
      const e = eventOf(id);
      if (!e) { stayed(job, outside.has(id) ? 'outside' : 'missing'); if (outside.has(id)) passOver(id); else problem(T('Event bulunamadı: {0}', id)); return; }
      if (e.once && W.fired[id]) { stayed(job, 'once'); return; }
      const c = eventContext(job), before = trail === null ? null : twin(c);
      if (e.when(c) === false) { stayed(job, 'trigger', () => whyAside(e.asks, before)); return; }
      W.fired[id] = W.day;
      reached('event', id, to);
      nested(() => {
        record('event', id, to, () => e.now(c), { by: causeOf(job), shown: e.hidden ? 0 : 1 });
        if (e.hidden || !e.options.length) return;
        // Great news go to every country: `show_major` says which, and `fire_for_sender = no` leaves out whoever sent it.
        const all = e.major && e.type === 'news_event' && (to === tag || !e.seenBy || e.seenBy(new Ctx(tag, tag, to)) !== false);
        if (to === tag && e.major && !e.toSender) return;
        if (e.super && (watched || (W.ai && (all || to === tag))) && firstToday(id)) tell({ k: 'mod', a: to, title: titleOf(e, c), text: plain(fill(variant(e.descs, e.desc, c), c)), pic: e.picture });
        if (to === tag || all || byHand(to)) {
          if (watched) { const i = answer(e, c); if (!e.super) note('news', titleOf(e, c), { t: to }); if (i >= 0) optionOf(e, i, c, to, job); }
          else if (W.ai) choose(job, -1, c);
          else { const asked = { id, to, from: job.from, ...(job.more ? { more: job.more } : {}), ...(c.tg ? { tg: c.tg } : {}) }; W.ask.push(asked); if (trail !== null) setCause(asked, causeOf(job)); stops.push({ kind: 'event', id }); }
        } else {
          const i = answer(e, c);
          if (i >= 0) { note('other', `${countryName(to)}: ${titleOf(e, c)} → ${plain(e.options[i].label)}`); optionOf(e, i, c, to, job); }
        }
      });
    }
    const optionOf = (e, i, c, to, job) => record('option', e.id, to, () => { e.options[i].run(c); e.after(c); }, { i, by: causeOf(job) });
    const titleOf = (e, c) => plain(fill(variant(e.titles, e.title, c), c)) || e.id;
    const firstToday = (id) => { if (shownOn !== W.day) { shownOn = W.day; shown.clear(); } return !shown.has(id) && Boolean(shown.add(id)); };
    const answer = (e, c) => pick(e.options.map(o => (o.when(c) === false ? 0 : Math.max(0, o.ai(c)))));
    function choose(job, index, begun) {
      const e = eventOf(job.id), c = begun || eventContext(job);
      const i = index < 0 ? answer(e, c) : index, o = e.options[i];
      if (!o) return;
      note('event', `${titleOf(e, c)}: ${plain(variant(o.names, o.label, c))}`, { id: job.id });
      W.hist2.push([W.day, 'e', job.id, i]);
      optionOf(e, i, c, job.to, job);
    }
    // What the event window shows.
    function eventView(job) {
      const e = eventOf(job.id), c = eventContext(job);
      return {
        id: job.id, type: e.type, title: fill(variant(e.titles, e.title, c), c) || job.id, desc: fill(variant(e.descs, e.desc, c), c), picture: e.picture,
        from: job.from !== job.to ? scopeName(job.from) : '', to: job.to !== tag && byHand(job.to) ? job.to : '',
        options: e.options.map((o, i) => ({ i, label: fill(variant(o.names, o.label, c), c) || T('Tamam'), open: o.when(c) !== false, unsure: o.when(c) === null, lines: describe(o.ast, c) })).filter(o => o.open),
      };
    }

    /* ----- the tree */

    // A grove is a list of focuses that belong together, ready to be played. `from`: the place of the first one.
    function plant(list, from = 0, byId = new Map()) {
    const focuses = list.map((f, n) => compiled(`focus:${f.id}`, () => {
      const i = from + n;
      const extra = parse((f.extra || []).join('\n'));
      const jointly = f.kind === 'joint_focus' && find(extra, 'joint_trigger'), part = (k) => effects(get(extra, k, []));
      const allow = find(extra, 'allow_branch'), select = find(extra, 'select_effect'), skip = find(extra, 'bypass_effect');
      const item = {
        i, id: f.id, title: f.title || f.id, cost: Number(f.cost), days: Math.max(1, Math.floor(Number(f.cost ?? 10) * FOCUS_DAYS + 1e-6)),
        groups: (f.groups || []).map(g => [...g]), mutually: f.mutually || [],
        ready: (f.available || '').trim() ? conditions(parse(f.available)) : yes,
        bypass: (f.bypass || '').trim() ? conditions(parse(f.bypass)) : null, anyway: get(extra, 'bypass_if_unavailable') === 'yes', exiled: get(extra, 'available_if_capitulated') === 'yes', stays: get(extra, 'cancelable') === 'no', autoBypass: get(extra, 'enable_automatic_bypass') !== 'no',
        allow: allow ? conditions(allow.v) : null,
        ai: (f.ai || '').trim() ? weight(parse(f.ai), 1) : weight(f.aiWillDo === undefined || f.aiWillDo === '' ? undefined : String(f.aiWillDo), 1),
        reward: effects(parse(f.reward)), select: select ? effects(select.v) : nothing, skipped: skip ? effects(skip.v) : nothing,
        children: [], cancels: get(extra, 'cancel_if_invalid') !== 'no', goesOn: get(extra, 'continue_if_invalid') === 'yes', source: f, extra,
        ...(jointly ? { jointly: conditions(jointly.v), origin: part('completion_reward_joint_originator'), member: part('completion_reward_joint_member') } : {}),
      };
      if (!byId.has(f.id)) byId.set(f.id, item);
      return item;
    }));
    for (const f of focuses) {
      f.parents = f.groups.map(g => g.map(id => byId.get(id)).filter(Boolean)).filter(g => g.length);
      f.rivals = f.mutually.map(id => byId.get(id)).filter(Boolean);
      for (const p of f.parents.flat()) p.children.push(f);
    }
    for (const f of focuses) for (const r of f.rivals) if (!r.rivals.includes(f)) r.rivals.push(f);  // the game reads one-sided ones like this too
    return { focuses, byId, skippable: focuses.some(f => f.bypass && f.autoBypass), branches: focuses.filter(f => f.allow) };
    }
    const treeId = (head) => get(parse(head || ''), 'id', '');
    const ours = { ...plant(data.focuses || []), id: treeId(data.head) };
    // A country may be given another tree while the game runs, see load_focus_tree. `woods`: those that the mod can load, by their id.
    const treeOfMod = (id) => (data.woods || NOTHING)[id] || (data.trees || NONE).find(x => !x.ready && treeId(x.head) === id);
    const woodland = once(id => { const x = treeOfMod(id); return x ? { ...plant(x.focuses), id } : NO_GROVE; });
    const grove = () => groveOf(tag);
    /* The trees of the other countries: that of the mod, else the ready-made one: a branch that some have of their own and
       a part common to all. They are compiled when a country first looks at its tree. */
    const planted = once((n) => { const x = data.trees[n]; return plant(x.focuses, x.common ? 1000 : 0); });
    const NO_GROVE = { focuses: NONE, byId: new Map(), skippable: false, branches: NONE, ready: true, id: '' };
    const groves = new Map();
    function groveOf(t) {
      if (t === tag) return W && W.tree ? woodland(W.tree) : ours;
      if (!full) return NO_GROVE;
      const other = peek(t) || NOTHING;
      if (other.tree) return woodland(other.tree);
      const root = other.was || t;  // who breaks away in a civil war goes on with the same tree
      let g = groves.get(root);
      if (g) return g;
      const all = data.trees.map((x, n) => [x, n]), mod = all.find(([x]) => !x.ready && x.tag === root), parts = mod ? [mod] : all.filter(([x]) => x.ready && (x.tag === root || x.common)), some = parts.map(([, n]) => planted(n));
      g = !some.length ? NO_GROVE : {
        focuses: some.flatMap(x => x.focuses), byId: some.length === 1 ? some[0].byId : new Map(some.flatMap(x => [...x.byId])),
        skippable: some.some(x => x.skippable), branches: some.flatMap(x => x.branches), ready: !mod, id: treeId(parts[0][0].head),
      };
      groves.set(root, g);
      return g;
    }
    // What was finished stays known; in the new tree it counts only when asked for. A focus that both have goes on.
    function loadTree(id, t, { keep = false, from = '' } = {}) {
      if (t !== tag && !full) return;
      const c = country(t), m = ownMind(t), root = t === tag ? ours.id : (delete c.tree, groveOf(t).id);
      if (id !== root && !treeOfMod(id)) { problem(T('Bu odak ağacı modda yok: {0}', id)); return; }
      if (t === tag) W.tree = id === root ? '' : id; else if (id !== root) c.tree = id;
      const { focuses, byId } = groveOf(t), done = from ? country(from).done : keep ? c.done : NOTHING;
      for (const f of focuses) { if (done[f.id]) c.done[f.id] = done[f.id]; else delete c.done[f.id]; delete m.byp[f.id]; delete m.open[f.id]; }
      if (m.focus && !byId.has(m.focus.id)) m.focus = null;
      findHidden(t);
      touch(t);
      if (t === tag) { note('focus', T('Odak ağacı değişti: {0}', id)); stops.push({ kind: 'tree', id }); }
    }
    // The states that a focus speaks of. The numbers in a random_list are chances, not states.
    const NAMES_STATE = /(^|_)state(_core|_claim|_owner|_controller)?$|^capital$/;  // not num_of_states or state_count
    function statesOf(f) {
      if (f.states) return f.states;
      const found = new Set(), seen = new Set(), body = (x) => (Array.isArray(x) ? x : parse(String(x || '')));
      const walk = (list, chances) => {
        for (const e of list) {
          const key = Number(e.k), value = isList(e.v) ? NaN : Number(e.v);
          if (!chances && isList(e.v) && baseStates.has(key)) found.add(key);
          if (/_variable$/.test(e.k)) continue;
          if (e.op === '=' && NAMES_STATE.test(e.k) && baseStates.has(value)) found.add(value);
          const script = (play.effects || {})[e.k] || (play.triggers || {})[e.k];
          if (script && !seen.has(e.k)) { seen.add(e.k); walk(parse(script), false); }
          if (isList(e.v)) walk(e.v, e.k === 'random_list');
        }
      };
      for (const x of [f.source.reward, f.source.available, f.source.bypass, f.extra]) walk(body(x), false);
      return (f.states = [...found].filter(Boolean));
    }
    function findHidden(t = tag) {
      const { branches, focuses: list } = groveOf(t), m = ownMind(t), hid = m.hid = {};
      frontiers.delete(t);
      if (!branches.length) return;
      const c = self(t);
      for (const f of branches) if (f.allow(c) === false) hid[f.id] = 1;
      let more = true;
      while (more) {  // what hangs below a hidden focus is hidden with it
        more = false;
        for (const f of list) if (!hid[f.id] && f.parents.some(g => g.every(p => hid[p.id]))) { hid[f.id] = 1; more = true; }
      }
    }
    const self = (t = tag) => new Ctx(t, t, t, null);
    // Focuses that could be started or skipped now, conditions aside. Most days nothing changes here.
    const frontiers = new Map();
    function reachable(t = tag) {
      let list = frontiers.get(t);
      if (!list) { const { done } = country(t), m = mindOf(t); frontiers.set(t, list = groveOf(t).focuses.filter(f => startable(f, done, m))); }
      return list;
    }
    const startable = (f, done, m) => !done[f.id] && !m.hid[f.id] && parentsDone(f, done, m) && !excluded(f, done);
    // After a focus only what hangs below it can be new.
    function advanceFrontier(f, t) {
      const list = frontiers.get(t);
      if (!list) return;
      const { done } = country(t), m = mindOf(t);
      frontiers.set(t, [...new Set([...list, ...f.children])].filter(x => startable(x, done, m)).sort((a, b) => a.i - b.i));
    }
    const parentsDone = (f, done, m) => f.parents.every(g => g.some(p => done[p.id])) || Boolean(m.open[f.id]);
    const excluded = (f, done) => f.rivals.some(r => done[r.id]);

    const barred = (f, t) => !f.exiled && Boolean(country(t).out);  // who has surrendered chooses only what allows it
    const skips = (f, c, t) => f.bypass(c) === true && (f.anyway || (!barred(f, t) && (f.ready === yes || f.ready(c) !== false)));
    // done, bypassed, active, open, unsure (a condition cannot be known), blocked, locked, excluded, hidden
    function status(f, c = self()) {
      const { done } = country(c.s), m = mindOf(c.s);
      if (done[f.id]) return m.byp[f.id] ? 'bypassed' : 'done';
      if (m.focus && m.focus.id === f.id) return 'active';
      if (m.hid[f.id]) return 'hidden';
      if (excluded(f, done)) return 'excluded';
      if (!parentsDone(f, done, m)) return 'locked';
      const r = W.easy.checks && c.s === tag ? true : barred(f, c.s) ? false : f.ready(c);
      return r === true ? 'open' : r === null ? 'unsure' : 'blocked';
    }
    function statuses(t = tag) {
      const c = self(t), list = groveOf(t).focuses, out = [];
      for (const f of list) out[f.i] = status(f, c);
      let more = true;
      while (more) {  // a branch that can no longer be reached is shown as closed
        more = false;
        for (const f of list) if (out[f.i] === 'locked' && f.parents.some(g => g.every(p => out[p.i] === 'excluded'))) { out[f.i] = 'excluded'; more = true; }
      }
      return list.map(f => out[f.i]);
    }
    // How long a focus takes: scripts can take something off its cost.
    const daysFor = (f, t) => { const { cut } = mindOf(t); return cut && cut[f.id] ? Math.max(1, Math.floor((f.cost - cut[f.id]) * FOCUS_DAYS + 1e-6)) : f.days; };
    function begin(id, t = tag) {
      const f = groveOf(t).byId.get(id), m = ownMind(t), c = self(t);
      if (!f || m.focus) return false;
      const s = status(f, c);
      if (s !== 'open' && s !== 'unsure') return false;
      if (m.steady) carryOn('', t);
      m.focus = { id, p: 0, need: daysFor(f, t) };
      if (t === tag) {
        W.hist2.push([W.day, 'f', id]);
        note('start', T('Odak başladı: {0}', plain(f.title)), { id });
      }
      record('focus', id, t, () => f.select(c), { part: 'begin' });
      return true;
    }
    // Focuses may say that they cannot be given up.
    const canAbandon = () => Boolean(W.focus) && !(grove().byId.get(W.focus.id) || NOTHING).stays;
    function abandon() { if (canAbandon()) { note('cancel', T('Odak bırakıldı: {0}', plain(focusName(W.focus.id)))); W.focus = null; } }
    // A joint focus is done for all that take part, and rewards whoever finished it and the others in their own ways.
    function doneTogether(f, t) {
      f.origin(self(t));
      for (const x of everyCountry()) {
        const c = new Ctx(x, x, t);
        if (x === t || f.jointly(c) !== true) continue;
        const own = groveOf(x).byId.get(f.id), m = own && ownMind(x);
        if (m && m.focus && m.focus.id === f.id) m.focus = null;
        f.reward(c); f.member(c);
        if (!country(x).done[f.id]) { country(x).done[f.id] = W.day || 1; if (own) advanceFrontier(own, x); }
        if (x === tag) note('done', T('{0} ortak odağı bitirdi: {1}', countryName(t), plain(f.title)), { id: f.id });
      }
    }
    function finish(f, how, t = tag) {
      const c = country(t);
      if (!f || c.done[f.id]) return;
      const m = ownMind(t);
      if (m.focus && m.focus.id === f.id) m.focus = null;
      reached('focus', f.id, t);
      if (how === 'bypassed') { m.byp[f.id] = 1; record('focus', f.id, t, () => f.skipped(self(t)), { part: 'bypass' }); } else record('focus', f.id, t, () => { f.reward(self(t)); if (f.jointly) doneTogether(f, t); });
      c.done[f.id] = W.day || 1;
      advanceFrontier(f, t);
      m.last = f.id;
      if (t !== tag) { if (how === 'done' && isGreat(t)) note('other', T('{0}, odağını bitirdi: {1}', countryName(t), plain(f.title)), { t, id: f.id }); return; }
      note(how, how === 'bypassed' ? T('Odak atlandı: {0}', plain(f.title)) : T('Odak bitti: {0}', plain(f.title)), { id: f.id });
      stops.push({ kind: 'focus', id: f.id, how });
    }
    /* focuses that go on and on: open once ten others are done, one at a time and none beside it, for Political Power every day */
    const STEADY_AFTER = 10, steadies = new Map();
    const palettes = (play.palettes || []).map((body) => {
      const ast = parse(body), land = find(ast, 'country');
      const list = all(ast, 'focus').filter(e => isList(e.v) && get(e.v, 'id')).map(({ v }) => ({
        id: get(v, 'id'), icon: get(v, 'icon', ''), cost: number(get(v, 'daily_cost', '1')), ast: v, mods: numbers(get(v, 'modifier', [])), exiled: get(v, 'available_if_capitulated') === 'yes',
        needs: [...get(v, 'enable', []), ...get(v, 'available', [])], ai: weight(get(v, 'ai_will_do', undefined), 1), select: effects(get(v, 'select_effect', [])), cancel: effects(get(v, 'cancel_effect', [])),
      }));
      for (const x of list) { x.ready = conditions(x.needs); if (!steadies.has(x.id)) steadies.set(x.id, x); }
      return { usual: get(ast, 'default') === 'yes', fits: land ? weight(land.v, 1) : () => 0, list };
    });
    // The palette that is meant most for the country, or else the usual one.
    function paletteOf(t) {
      let best = null, top = 0;
      const c = self(t);
      for (const p of palettes) { const n = p.fits(c) || (p.usual ? 1e-6 : 0); if (n > 0 && n >= top) {  // of two alike the later file counts: the mod's lies over the ready-made one
        top = n; best = p; } }
      return best ? best.list : NONE;
    }
    const steadyCost = (t) => { const { steady } = mindOf(t), x = steady && steadies.get(steady); return x ? Number(valueOf(x.cost, self(t))) || 0 : 0; };
    const steadyStop = (x, t) => (W.easy.checks && t === tag && !mindOf(t).focus ? '' : Object.keys(country(t).done).length < STEADY_AFTER ? T('Önce {0} odak bitir', STEADY_AFTER) : mindOf(t).focus ? T('Başka bir odak sürüyor.') : barred(x, t) || x.ready(self(t)) === false ? T('Koşulu sağlanmıyor') : '');
    // Begins one of them; without a name the one under way ends.
    function carryOn(id, t = tag) {
      const m = ownMind(t), old = m.steady && steadies.get(m.steady), x = id ? paletteOf(t).find(y => y.id === id) : null;
      if (id && (!x || steadyStop(x, t))) return false;
      if (m.steady) { m.steady = ''; touch(t); if (old) old.cancel(self(t)); if (t === tag && !x) note('cancel', T('Sürekli odak bitti: {0}', plain(text(old ? old.id : '') || (old || NOTHING).id || ''))); }
      if (!x) return true;
      m.steady = id;
      touch(t);
      if (t === tag) { W.idle = 0; note('start', T('Sürekli odak başladı: {0}', plain(text(id) || id))); }
      x.select(self(t));
      return true;
    }
    function chooseSteady(t) {
      const c = self(t), list = palettes.length ? paletteOf(t).filter(x => !steadyStop(x, t)) : NONE, i = list.length ? pick(list.map(x => Math.max(0, x.ai(c)))) : -1;
      if (i >= 0) carryOn(list[i].id, t);
    }
    // The focuses that the computer takes before all others for the played country: the way that a study is to try.
    const wayFirst = new Set(options.first || NONE);
    function chooseFocus(t = tag) {
      const c = self(t), { last } = mindOf(t), way = t === tag && wayFirst.size > 0;
      let best = null, top = 0;
      for (const f of reachable(t)) {
        if ((t !== tag && toCome(t, f)) || f.ready(c) === false) continue;
        if (way) { if (wayFirst.has(f.id)) return f; if (f.rivals.some(r => wayFirst.has(r.id))) continue; }  // nor what would close it
        let w = f.ai(c);
        if (last && f.parents.some(g => g.some(p => p.id === last))) w *= 1.5;
        const roll = random() * w;
        if (roll > top) { top = roll; best = f; }
      }
      return best;
    }

    /* ----- decisions */

    const decisions = new Map();
    /* Decisions that name no targets but say how to find them, in countries or in states: each target has an entry of its
       own, `name@GER` or `name@64`, which is made when it is first asked for. */
    const seekers = new Map(), aimed = new Map();
    const decisionOf = (id) => {
      const known = decisions.get(id) || aimed.get(id);
      if (known) return known;
      const cut = id.lastIndexOf('@'), base = cut > 0 ? seekers.get(id.slice(0, cut)) : undefined;
      if (base) aimed.set(id, { ...base, id, target: id.slice(cut + 1) });
      return base && aimed.get(id);
    };
    function seekerOf(ast) {
      const list = wantedIn(ast), states = get(ast, 'state_target', '');
      if (list) return list;
      if (!states) return () => everyCountry();
      if (/^any_(owned|controlled)_state$/.test(states)) return STATE_LISTS[states.slice(4)];
      return states === 'yes' || states === 'any' ? () => [...baseStates.keys()].filter(Boolean) : () => ((play.places || NOTHING).continent || NOTHING)[states] || NONE;
    }
    // Looked for once a day, as in the game, and again when the player has done something.
    const sought = new Map();
    function targetsOf(d, t) {
      const key = `${d.key}|${t}`, known = sought.get(key);
      if (known && known.day === W.day) return known.list;
      const list = [], c = self(t);
      if (d.root(c) !== false) for (const s of new Set(d.who(c) || NONE)) {
        if (s === t && typeof s === 'string' ? !d.ghosts && !find(d.ast, 'target_array') : typeof s === 'string' ? !d.ghosts && exists(s) === false : !stateOf(s)) continue;
        const entry = decisionOf(`${d.key}@${s}`);
        if (entry.targetReady(at(entry, t)) !== false) list.push(entry);
      }
      sought.set(key, { day: W.day, list });
      return list;
    }
    for (const [cat, id, body] of play.decisions || []) {
      const ast = parse(body), days = (k) => { const e = find(ast, k); return e ? number(e.v) : null; };
      const targets = find(ast, 'targets') && !find(ast, 'target_array'), part = parse((play.categories || {})[cat] || ''), seeks = !targets && ['target_array', 'state_target', 'target_trigger'].some(k => find(ast, k)) && get(ast, 'state_target') !== 'no';
      origin = `decision:${id}`;
      const base = {
        cat, ast, numbers: inBlocks(ast), allowed: conditions(get(ast, 'allowed', [])), shown: conditions(get(ast, 'visible', [])), ready: conditions(get(ast, 'available', [])), goal: Boolean(find(ast, 'available')),
        catAllowed: conditions(get(part, 'allowed', [])), catShown: conditions(get(part, 'visible', [])),
        cost: number(get(ast, 'cost', '0')), pays: find(ast, 'custom_cost_trigger') ? conditions(get(ast, 'custom_cost_trigger', [])) : null, costText: get(ast, 'custom_cost_text', ''),
        once: get(ast, 'fire_only_once') === 'yes', lasts: days('days_remove'), again: days('days_re_enable'), limit: days('days_mission_timeout'),
        starts: find(ast, 'activation') ? conditions(get(ast, 'activation', [])) : null, selectable: get(ast, 'selectable_mission') === 'yes',
        run: effects(get(ast, 'complete_effect', [])), end: effects(get(ast, 'remove_effect', [])), fail: effects(get(ast, 'timeout_effect', [])), stop: effects(get(ast, 'cancel_effect', [])),
        endsWhen: find(ast, 'remove_trigger') ? conditions(get(ast, 'remove_trigger', [])) : null, cancelsWhen: find(ast, 'cancel_trigger') ? conditions(get(ast, 'cancel_trigger', [])) : null,
        targetReady: conditions([...get(ast, 'target_trigger', []), ...get(ast, 'target_root_trigger', [])]), ghosts: get(ast, 'target_non_existing') === 'yes', hides: get(ast, 'cancel_if_not_visible') === 'yes',
        ai: weight(get(ast, 'ai_will_do', undefined), 1), good: get(ast, 'is_good') === 'yes', icon: isList(get(ast, 'icon', '')) ? '' : get(ast, 'icon', ''),
      };
      if (targets) for (const t of words(get(ast, 'targets'))) decisions.set(`${id}@${t}`, { ...base, id: `${id}@${t}`, key: id, target: t });
      else if (seeks) seekers.set(id, { ...base, id, key: id, target: '', root: conditions(get(ast, 'target_root_trigger', [])), who: seekerOf(ast) });
      else decisions.set(id, { ...base, id, key: id, target: '' });
    }
    origin = '';
    const starting = (d) => d.limit !== null && d.starts, starters = [...decisions.values()].filter(starting), seekingStarters = [...seekers.values()].some(starting);
    const at = (d, t = tag) => new Ctx(t, t, d.target ? (/^\d+$/.test(d.target) ? Number(d.target) : d.target) : t, null);
    const usables = new Map();  // of every country; `allowed` is read once, when the game starts
    function usableDecisions(t = tag) {
      let list = usables.get(t);
      if (!list) { const fits = d => d.allowed(at(d, t)) !== false && d.catAllowed(at(d, t)) !== false; usables.set(t, list = { fixed: [...decisions.values()].filter(fits), seek: [...seekers.values()].filter(fits) }); }
      return list.seek.length ? [...list.fixed, ...list.seek.flatMap(d => targetsOf(d, t))] : list.fixed;
    }
    const isMission = (d) => d.limit !== null;
    function decisionState(d, t = tag) {
      const m = mindOf(t);
      if (m.dec[d.id] !== undefined) return 'running';
      if (m.mis[d.id] !== undefined) return 'mission';
      if ((d.once && m.taken[d.id]) || (m.wait[d.id] || 0) > W.day) return 'waiting';
      const c = at(d, t);
      if (W.easy.checks && t === tag && !(isMission(d) && !d.selectable) && d.targetReady(c) !== false) return 'open';
      if (d.catShown(c) === false || d.shown(c) === false || d.targetReady(c) === false) return 'hidden';
      if (isMission(d) && !d.selectable) return 'hidden';
      const r = d.ready(c);
      return r === false || !affordable(d, c) ? 'blocked' : r === null || d.shown(c) === null ? 'unsure' : 'open';
    }
    const affordable = (d, c) => (d.pays ? d.pays(c) !== false : country(c.s).pp >= (valueOf(d.cost, c) || 0));
    function takeDecision(id, free = false, t = tag) {
      const d = decisionOf(id);
      if (!d) { if (free) { if (outside.has(id)) passOver(id, true); else problem(T('Karar bulunamadı: {0}', id)); } return false; }
      const c = at(d, t), m = ownMind(t);
      if (!free) {
        const s = decisionState(d, t);
        if (s !== 'open' && s !== 'unsure') return false;
        if (!d.pays) country(t).pp -= valueOf(d.cost, c) || 0;
      }
      if (isMission(d)) { startMission(id, t); return true; }
      if (t === tag) W.hist2.push([W.day, 'd', id]);
      m.taken[id] = (m.taken[id] || 0) + 1;
      if (t === tag) note('decision', T('Karar: {0}', plain(decisionName(d))), { id });
      else if (isGreat(t)) note('other', `${countryName(t)}: ${plain(decisionName(d, t))}`, { t });
      const days = d.lasts === null ? 0 : valueOf(d.lasts, c);
      if (d.lasts !== null) { m.dec[id] = days < 0 ? 1e9 : W.day + days; if (d.numbers.length) touch(t); }
      reached('decision', d.key, t, id);
      record('decision', id, t, () => d.run(c));
      if (d.lasts === null) rest(d, t);
      if (t === tag) sought.clear();
      return true;
    }
    function rest(d, t = tag) { const { wait } = ownMind(t); if (d.again !== null && !d.once) wait[d.id] = W.day + (valueOf(d.again, at(d, t)) || 0); else if (d.once) wait[d.id] = 1e9; }
    function endDecision(id, normally = true, t = tag) {
      const d = decisionOf(id), m = mindOf(t);
      if (!d || m.dec[id] === undefined) return;
      delete m.dec[id];
      if (d.numbers.length) touch(t);
      rest(d, t);
      if (normally) { if (t === tag) note('decision', T('Karar bitti: {0}', plain(decisionName(d)))); record('decision', id, t, () => d.end(at(d, t)), { part: 'end' }); }
    }
    function startMission(id, t = tag) {
      const d = decisionOf(id), m = ownMind(t);
      if (!d || m.mis[id] !== undefined) return;
      m.mis[id] = W.day + (valueOf(d.limit, at(d, t)) || 0);
      if (t !== tag) return;
      if (t === tag) W.hist2.push([W.day, 'd', id]);
      note('mission', T('Görev başladı: {0}', plain(decisionName(d))), { id });
      stops.push({ kind: 'mission', id });
    }
    const decisionName = (d, t = tag) => fill(loc[d.key] || d.key, at(d, t));
    // The end of what a country has under way, and the missions that begin by themselves.
    function followUp(t) {
      const m = mindOf(t);
      for (const id in m.dec) {
        const d = decisionOf(id), c = at(d, t);
        if ((d.cancelsWhen && d.cancelsWhen(c) === true) || (d.hides && d.shown(c) === false)) { endDecision(id, false, t); record('decision', id, t, () => d.stop(c), { part: 'cancel' }); }
        else if (W.day >= m.dec[id] || (d.endsWhen && d.endsWhen(c) === true)) endDecision(id, true, t);
      }
      for (const id in m.mis) {
        const d = decisionOf(id), c = at(d, t), over = () => { delete m.mis[id]; };
        if ((d.cancelsWhen && d.cancelsWhen(c) === true) || (d.hides && d.shown(c) === false)) { over(); record('decision', id, t, () => d.stop(c), { part: 'cancel' }); }
        else if (!d.selectable && d.goal && d.ready(c) === true) { over(); m.taken[id] = 1; rest(d, t); if (t === tag) note('mission', T('Görev tamamlandı: {0}', plain(decisionName(d)))); reached('decision', d.key, t); record('decision', id, t, () => d.run(c)); }
        else if (W.day >= m.mis[id]) { over(); m.taken[id] = 1; rest(d, t); if (t === tag) note('fail', T('Görev başarısız: {0}', plain(decisionName(d)))); record('decision', id, t, () => d.fail(c), { part: 'fail' }); if (t === tag) stops.push({ kind: 'fail', id }); }
      }
    }
    function startMissions(t, list) {
      const m = mindOf(t);
      for (const d of list) {
        if (m.mis[d.id] !== undefined || (d.once && m.taken[d.id]) || (m.wait[d.id] || 0) > W.day) continue;
        const c = at(d, t);
        if (d.starts(c) === true && d.shown(c) !== false && d.allowed(c) !== false && d.catAllowed(c) !== false && d.catShown(c) !== false) startMission(d.id, t);
      }
    }
    // The computer takes the decision that it likes best.
    function decide(t) {
      if (t !== tag && byHand(t)) return;
      const { dec } = mindOf(t), { pp } = country(t);
      let best = null, top = 0;
      for (const d of usableDecisions(t)) {
        if ((isMission(d) && !d.selectable) || dec[d.id] !== undefined || (typeof d.cost === 'number' && !d.pays && d.cost > pp) || decisionState(d, t) !== 'open') continue;
        const roll = random() * d.ai(at(d, t));
        if (roll > top) { top = roll; best = d; }
      }
      if (best) takeDecision(best.id, false, t);
    }

    /* ----- laws, advisors and designers */

    // The places of a government. The mod's own list of categories changes or extends these.
    const seats = new Map();
    const seat = (id, group) => { let s = seats.get(id); if (!s) seats.set(id, s = { id, group, n: 0, cost: 150, removal: 0 }); return s; };
    for (const id of ['mobilization_laws', 'economy', 'trade_laws']) Object.assign(seat(id, 'laws'), { n: 1, removal: -1 });
    for (const [group, ...ids] of [['political_advisor', 'political_advisor', 'political_advisor', 'political_advisor'], ['military_staff', 'theorist', 'army_chief', 'navy_chief', 'air_chief', 'high_command', 'high_command', 'high_command'],
      ['research_production', 'tank_manufacturer', 'naval_manufacturer', 'aircraft_manufacturer', 'materiel_manufacturer', 'industrial_concern']]) for (const id of ids) seat(id, group).n++;
    for (const [group, body] of Object.entries(play.ideaTags || {})) {
      const ast = parse(body), named = [...all(ast, 'slot'), ...all(ast, 'character_slot')].map(e => e.v);
      for (const id of new Set(named)) {
        const s = Object.assign(seat(id, group), { group, n: named.filter(x => x === id).length });
        if (find(ast, 'cost')) s.cost = Number(get(ast, 'cost')) || 0;
        if (find(ast, 'removal_cost')) s.removal = Number(get(ast, 'removal_cost')) || 0;
        if (get(ast, 'hidden') === 'yes') s.hidden = true;
      }
    }

    const personName = (id) => { const n = get(parse(play.characters[id] || ''), 'name', id); return text(n) || n; };
    // Everything a country can have as an idea: spirits, laws, designers and people in office.
    function makeIdea(id, cat, ast, more = {}) {
      const place = seats.get(cat), traits = words(get(ast, 'traits', [])).filter(t => typeof t === 'string');
      const job = Boolean(place) || Boolean(more.law) || Boolean(more.designer);
      if (job && !place) seat(cat, more.law ? 'laws' : 'research_production').n = 1;
      return {
        id, cat, ast, traits, job, law: false, person: '', ...more,
        rules: find(ast, 'rule') ? rulesIn(ast, 'rule') : null, when: find(ast, 'do_effect') ? conditions(get(ast, 'do_effect', [])) : null,
        numbers: [...inBlocks(ast), ...traits.flatMap(t => (play.traits[t] === undefined ? [] : traitNumbers(t)))],
        gear: ((list) => (list.length ? list : null))([ast, ...traits.map(t => parse(play.traits[t]))].flatMap(x => boonLines(get(x, 'equipment_bonus')))),
        start: effects(get(ast, 'on_add', [])), end: effects(get(ast, 'on_remove', [])), leaves: find(ast, 'cancel') ? conditions(get(ast, 'cancel', [])) : null,
        ...(job ? {
          allowed: conditions(get(ast, 'allowed', [])), shown: conditions(get(ast, 'visible', [])), ready: conditions(get(ast, 'available', [])), ai: weight(get(ast, 'ai_will_do', undefined), 1),
          cost: number(get(ast, 'cost', String(seats.get(cat).cost))), removal: Number(get(ast, 'removal_cost', String(seats.get(cat).removal))) || 0, stays: get(ast, 'can_be_fired') === 'no',
        } : {}),
      };
    }
    const ideas = new Map(), people = new Map();
    for (const [id, i] of Object.entries(play.ideas || {})) ideas.set(id, makeIdea(id, i.cat, parse(i.body), { law: i.law, ...(i.designer ? { designer: true } : {}) }));
    const roleOf = (person, ast) => makeIdea(get(ast, 'idea_token', `${person}_${get(ast, 'slot', '')}`), get(ast, 'slot', 'political_advisor'), ast, { person, name: personName(person), role: true });
    for (const [person, body] of Object.entries(play.characters || {})) for (const e of all(parse(body), 'advisor')) {
      const i = roleOf(person, e.v);
      ideas.set(i.id, i);
      people.set(i.id, i);
    }
    const jobs = [...ideas.values()].filter(i => i.job), leaving = [...ideas.values()].some(i => i.leaves);  // whether any has an end of its own
    // Roles that a script gave somebody are part of the saved game, so they are found by their text.
    const given = new Map();
    function ideaOf(id) {
      const known = ideas.get(id);
      if (known) return known;
      for (const t in W ? W.c : {}) {
        const r = W.c[t].roles[id];
        if (!r) continue;
        const key = `${r[0]}|${r[1]}`;
        if (!given.has(key)) given.set(key, roleOf(r[0], parse(r[1])));
        return given.get(key);
      }
      return undefined;
    }
    const holders = (c, cat) => Object.keys(c.ideas).filter(id => { const i = ideaOf(id); return i && i.job && i.cat === cat; });
    function heldIn(c, cat) {
      if (c !== W.c[tag]) return holders(c, cat);
      let list = held.get(cat);
      if (!list) held.set(cat, list = holders(c, cat));
      return list;
    }
    const inCountry = (c, i) => !i.role || (c.men[i.person] === 1 && c.roles[i.id] !== 0);
    // `allowed` is read once for every country, when the game starts.
    const allowedJobs = new Map();
    function candidates(cat, t = tag) {
      const c = country(t);
      let known = allowedJobs.get(t);
      if (!known) {
        const x = self(t);
        allowedJobs.set(t, known = new Map());
        for (const i of jobs) if (i.allowed(x) !== false) (known.get(i.cat) || known.set(i.cat, []).get(i.cat)).push(i);
      }
      const list = (known.get(cat) || NONE).filter(i => inCountry(c, i));
      for (const id in c.roles) if (c.roles[id] && !ideas.has(id)) { const i = ideaOf(id); if (i.cat === cat) list.push(i); }
      return list;
    }
    let person = '';  // whose requirements are being read
    const about = (i, read, x) => { const old = person; person = i.person; try { return read(x); } finally { person = old; } };
    const jobCost = (i, x = self()) => Math.max(0, Math.round((valueOf(i.cost, x) || 0) * Math.max(0, 1 + mod(x.s, `${i.cat}_cost_factor`) + (i.role ? mod(x.s, `${get(i.ast, 'ledger', 'civilian')}_advisor_cost_factor`) : 0))));
    // held, hidden, open, unsure, blocked (a requirement), poor (too little political power)
    function jobState(i, x = self()) {
      const c = country(x.s);
      if (i.id in c.ideas) return 'held';
      if (about(i, i.shown, x) === false) return 'hidden';
      const r = about(i, i.ready, x);
      return r === false ? 'blocked' : jobCost(i, x) > c.pp ? 'poor' : r === null ? 'unsure' : 'open';
    }
    function appoint(id, instead, t = tag) {
      const i = ideaOf(id), c = country(t), x = self(t);
      if (!i || !i.job || !['open', 'unsure'].includes(jobState(i, x))) return false;
      const held = heldIn(c, i.cat), out = i.law ? null : held.length >= (seats.get(i.cat) || { n: 1 }).n ? instead : null;
      if (out === undefined || (out && (!held.includes(out) || !dismiss(out)))) return false;
      c.pp -= jobCost(i, x);
      if (t === tag) W.hist2.push([W.day, 'i', id]);
      addIdea(t, id);
      if (t !== tag) { if (isGreat(t)) note('other', `${countryName(t)}: ${i.law ? T('Yasa değişti: {0}', plain(ideaName(id))) : T('Göreve geldi: {0}', plain(ideaName(id)))}`, { t }); return true; }
      note('hire', i.law ? T('Yasa değişti: {0}', plain(ideaName(id))) : T('Göreve geldi: {0}', plain(ideaName(id))), { idea: id });
      return true;
    }
    const canLeave = (i) => !i.law && !i.stays && i.removal >= 0 && i.removal <= country(tag).pp && !(country(tag).firm || NOTHING)[i.id];
    function dismiss(id) {
      const i = ideaOf(id), c = country(tag);
      if (!i || !(id in c.ideas) || !canLeave(i)) return false;
      c.pp -= i.removal;
      dropIdea(tag, id);
      note('hire', T('Görevden ayrıldı: {0}', plain(ideaName(id))), { idea: id });
      return true;
    }
    function startLaws(t = tag) {
      const x = self(t), c = country(t);
      for (const cat of new Set(jobs.filter(i => i.law).map(i => i.cat))) {
        if (heldIn(c, cat).length) continue;
        const first = candidates(cat, t).find(i => get(i.ast, 'default') === 'yes' && i.ready(x) !== false);
        if (first) addIdea(t, first.id);
      }
    }
    // Once a week the computer looks for the best law or person it can pay.
    function govern(t = tag) {
      const c = country(t), x = self(t);
      let best = null, top = 0;
      const sits = new Map();  // who sits where, in one go for all seats
      for (const id in c.ideas) { const i = ideaOf(id); if (i && i.job) { const list = sits.get(i.cat); if (list) list.push(id); else sits.set(i.cat, [id]); } }
      for (const [cat, s] of seats) {
        if (s.hidden) continue;
        const held = sits.get(cat) || NONE, law = held.length && ideaOf(held[0]).law;
        if (!law && held.length >= s.n) continue;
        const now = law ? ideaOf(held[0]).ai(x) : 0;
        for (const i of candidates(cat, t)) {
          if (jobCost(i, x) > c.pp || jobState(i, x) !== 'open') continue;  // the price first: conditions take longer
          const w = i.ai(x);
          if (w <= now) continue;
          const roll = random() * w;
          if (roll > top) { top = roll; best = i; }
        }
      }
      if (best) appoint(best.id, undefined, t);
    }

    /* ----- economy: consumer goods, construction, resources */

    // Used where the game's own files are not there to be read. cost: production needed for one level, max: levels in a
    // state or, for prov, in a province, coast: only by the sea, conv: what it costs to turn another factory into it
    const YARD = {
      industrial_complex: { cost: 10800, shared: 1, max: 20, fast: 1, conv: 9000 }, arms_factory: { cost: 7200, shared: 1, max: 20, fast: 1, conv: 4000 }, dockyard: { cost: 6400, shared: 1, max: 20, fast: 1, coast: 1 }, synthetic_refinery: { cost: 14500, shared: 1, max: 3, fast: 1 }, fuel_silo: { cost: 5000, shared: 1, max: 15, fast: 1 },
      infrastructure: { cost: 6000, max: 5 }, air_base: { cost: 1250, max: 10, fast: 1 }, anti_air_building: { cost: 2500, max: 5, fast: 1 }, radar_station: { cost: 3375, max: 6, fast: 1 }, nuclear_reactor: { cost: 30000, shared: 1, max: 1, fast: 1 }, rocket_site: { cost: 6400, shared: 1, max: 3, fast: 1 },
      naval_base: { cost: 5000, max: 10, fast: 1, prov: 1, coast: 1 }, bunker: { cost: 500, more: 500, max: 10, prov: 1 }, coastal_bunker: { cost: 500, more: 500, max: 10, prov: 1, coast: 1 }, supply_node: { cost: 20000, max: 1, prov: 1 },
    };
    const yards = new Map(Object.entries(YARD));
    for (const [id, body] of Object.entries(play.buildings || {})) {
      const ast = parse(body), cap = get(ast, 'level_cap', []), cost = Number(get(ast, 'base_cost', '0')), usual = YARD[id] || NOTHING, says = (k) => find(cap, k) || find(ast, k);
      const prov = Boolean(find(cap, 'province_max')) || get(ast, 'provincial') === 'yes', given = get(ast, 'country_modifiers', []), y = {
        cost, more: Number(get(ast, 'per_level_extra_cost', '0')) || 0, shared: get(cap, 'shares_slots', get(ast, 'shares_slots')) === 'yes' ? 1 : 0,
        max: Number(get(cap, prov ? 'province_max' : 'state_max', get(ast, 'max_level', '0'))) || 0, fast: get(ast, 'infrastructure_construction_effect') === 'yes' ? 1 : 0,
        prov: prov ? 1 : 0, coast: says('only_costal') || says('only_coastal') ? 1 : usual.coast || 0, conv: Number(get(ast, 'base_cost_conversion', usual.conv || '0')) || 0,
        state: numbers(get(ast, 'state_modifiers', [])), land: numbers(get(given, 'modifiers', given)), for: words(get(given, 'enable_for_controllers', [])), tags: all(ast, 'tags').flatMap(e => words(e.v)).concat(find(ast, 'specialization') ? ['facility'] : []), spec: get(ast, 'specialization', ''),
      };
      if (!cost && !y.max) continue;
      yards.set(id, y);
      for (const [k, kind] of [['general_production', 'civ'], ['military_production', 'mil'], ['naval_production', 'nav']]) if (Number(get(ast, k, '0')) > 0) WORKS[id] = kind;
    }
    const grants = [...yards].filter(([, y]) => (y.land || NONE).length), giving = [...yards].filter(([, y]) => (y.state || NONE).length);
    for (const [id, t] of Object.entries(play.techs || {})) for (const b in t.lv || NOTHING) { const y = yards.get(b); if (y) (y.tech || (y.tech = [])).push([id, t.lv[b]]); }

    /* states: slots, buildings and modifiers

       b: the levels of its buildings, pb: { province: { building: level } } of those that stand in a province; these are
       in b as well, as far as the rest of the game needs them. dm: { 'building' or 'building@province': [damage, speed of
       the repair] }, dyn: { modifier: until }, only: { modifier: the country it is meant for }, sm: [[what, until], ...]
       from scripts, pm: { province: { modifier: until } }, law: the occupation law, gar: strength of the garrison. */
    const placesKnown = new Map();
    const splitOnce = (text) => { let v = placesKnown.get(text); if (!v) placesKnown.set(text, v = text.split(' ')); return v; };
    const provincesOf = (s) => (s.p ? splitOnce(s.p) : s.pb ? Object.keys(s.pb) : NONE);
    const byTheSea = (s, p) => (s.sea !== undefined ? Boolean(s.sea) && splitOnce(s.sea).includes(p) : ground ? coastal(s.id) : true);
    const inProvince = (s, b, p) => ((s.pb && s.pb[p]) || NOTHING)[b] || 0;
    // The levels of a building: those in the provinces together.
    function storeys(s, b) {
      const y = yards.get(b);
      if (!y || !y.prov || !s.pb) return s.b[b] || 0;
      let n = 0;
      for (const p in s.pb) n += s.pb[p][b] || 0;
      return n;
    }
    const harm = (s, key) => ((s.dm && s.dm[key]) || NONE)[0] || 0;
    const sound = (s, b) => Math.max(0, Math.floor((s.b[b] || 0) - harm(s, b) + 1e-9));  // levels that work
    // What the rest of the game sees of the buildings in the provinces: ports together, of the fortresses the usual level.
    function tallyUp(s, b) {
      let n = 0, some = 0;
      for (const p in s.pb) if (s.pb[p][b]) { n += Math.max(0, s.pb[p][b] - harm(s, `${b}@${p}`)); some++; }
      n = b === 'bunker' || b === 'coastal_bunker' ? Math.round(n / Math.max(1, some)) : Math.floor(n + 1e-9);
      if (n) s.b[b] = n; else delete s.b[b];
    }
    for (const s of baseStates.values()) for (const p in s.pb || NOTHING) for (const b in s.pb[p]) if (s.b[b] === undefined) { s.b = { ...s.b }; tallyUp(s, b); }
    // Where a building without a place of its own goes: where it stands already, or by the sea, or to the greatest town.
    function siteFor(s, b, free = false) {
      const y = yards.get(b), all = provincesOf(s), fits = all.filter(p => (!y.coast || byTheSea(s, p)) && (!free || inProvince(s, b, p) < (y.max || 99)));
      const towns = s.tw || NONE, worth = (p) => (inProvince(s, b, p) ? 1000 : 0) + ((towns.find(t => t[0] === p) || NONE)[1] || 0);
      return fits.reduce((best, p) => (best === '' || worth(p) > worth(best) ? p : best), '') || (all.length || free ? '' : '0');
    }
    function setLevel(id, b, n, p) {
      const y = yards.get(b), s = writeState(id);
      if (!s) return;
      n = Math.max(0, Math.round(n));
      if (y && y.prov) {
        const at = p || siteFor(s, b) || provincesOf(s)[0] || '0';
        s.pb = { ...s.pb, [at]: { ...(s.pb || NOTHING)[at], [b]: n } };
        if (!n) { delete s.pb[at][b]; mend(s, `${b}@${at}`, 0); if (!Object.keys(s.pb[at]).length) delete s.pb[at]; }
        tallyUp(s, b);
      } else { s.b[b] = n; if (harm(s, b) > n) mend(s, b, n); }
      works++;
      madePort(b);
      if (grants.length) touch(holder(id));
    }
    const buildUp = (id, b, by, p) => { const s = stateOf(id); if (s) setLevel(id, b, (yards.get(b) || NOTHING).prov ? inProvince(s, b, p || siteFor(s, b)) + by : (s.b[b] || 0) + by, p || ((yards.get(b) || NOTHING).prov ? siteFor(s, b) : '')); };
    function mend(s, key, n, speed) {
      const old = s.dm && s.dm[key];
      if (n > 0) { s.dm = { ...s.dm, [key]: [round2(n), speed ?? (old ? old[1] : 0)] }; W.dmg[s.id] = 1; }
      else if (old) { s.dm = { ...s.dm }; delete s.dm[key]; if (!Object.keys(s.dm).length) delete s.dm; }
    }
    function damage(id, b, n, p, speed = 0) {
      const s = writeState(id), y = yards.get(b), key = y && y.prov ? `${b}@${p || siteFor(s, b)}` : b;
      if (!s) return;
      mend(s, key, Math.min(y && y.prov ? inProvince(s, b, key.slice(b.length + 1)) : s.b[b] || 0, harm(s, key) + n), speed);
      if (y && y.prov) tallyUp(s, b);
      works++;
    }
    // Every day something of each damaged building is put right: the more factories the holder has, the more.
    const REPAIR = 8;  // much faster than building anew
    function repairs() {
      for (const key in W.dmg) {
        const id = Number(key), old = stateOf(id), t = old && old.dm ? holder(id) : '';
        if (!old || !old.dm) { delete W.dmg[key]; continue; }
        if (W.bat[id] || !t) continue;
        const list = Object.keys(old.dm), hands = clamp(factoriesOf(t).civ, 1, PER_PROJECT) * REPAIR * PER_FACTORY / list.length, m = stateMods(old);
        const left = list.map((k) => {
          const b = k.split('@')[0], speed = 1 + mod(t, 'industry_repair_factor') + mod(t, 'industry_free_repair_factor') + mod(t, `repair_speed_${b}_factor`) + (m[`state_repair_speed_${b}_factor`] || 0) + (old.dm[k][1] || 0);
          return old.dm[k][0] - hands * Math.max(0, speed) / ((yards.get(b) || NOTHING).cost || 7200);
        });
        const s = writeState(id);  // only now: it forgets what was counted before
        list.forEach((k, i) => {
          if (left[i] < 0.005) mend(s, k, 0); else s.dm = { ...s.dm, [k]: [left[i], s.dm[k][1]] };
          if ((yards.get(k.split('@')[0]) || NOTHING).prov) tallyUp(s, k.split('@')[0]);
        });
        if (!s.dm) delete W.dmg[key];
        works++;
      }
    }

    // Everything that changes a state, each with its numbers: its category, modifiers from scripts, buildings, the law of who occupies it.
    const loud = [...kindsOfState.values()].some(k => k.more.length) || giving.length > 0 || Object.keys(play.occupation || {}).length > 0;
    const lawNumbers = once(id => numbers(get(parse((play.occupation || {})[id] || ''), 'state_modifier', [])));
    const usualLaw = Object.keys(play.occupation || {}).find(id => /^default/.test(id)) || Object.keys(play.occupation || {}).find(id => get(parse(play.occupation[id]), 'starting_law') === 'yes') || '';
    const lawOf = (s) => { const h = s.con || s.owner; return s.law || (country(h).laws || NOTHING)[s.cores[0]] || (country(h).laws || NOTHING)[''] || usualLaw; };
    function influences(s) {
      const out = [], own = (n) => (typeof n === 'function' ? Number(n(new Ctx(s.id, s.id, s.owner, null))) || 0 : n), kind = kindsOfState.get(s.cat);
      if (kind && kind.more.length) out.push({ kind: 'cat', id: s.cat, numbers: kind.more });
      for (const id in s.dyn || NOTHING) if (!(s.only && s.only[id]) || s.only[id] === s.owner) {
        if (asking && alive(id)) continue;
        const read = () => applies(id, new Ctx(s.id, s.id, s.owner, null)) && dynamicNumbers(id).map(([k, n]) => [k, own(n)]), list = alive(id) ? inPlain(read) : read();
        if (list) out.push({ kind: 'dyn', id, until: s.dyn[id], numbers: list });
      }
      for (const [what, until] of s.sm || NONE) out.push({ kind: 'script', id: typeof what === 'string' ? what : '', until, numbers: typeof what === 'string' ? staticNumbers(what) : what });
      for (const [b, y] of giving) if (s.b[b]) { const n = sound(s, b); if (n) out.push({ kind: 'built', id: b, n, numbers: y.state.map(([k, v]) => [k, v * n]) }); }
      if (taken(s) && !s.cores.includes(holder(s.id)) && lawOf(s)) out.push({ kind: 'law', id: lawOf(s), numbers: lawNumbers(lawOf(s)) });
      return out;
    }
    function stateMods(s) {
      if (!loud && !s.dyn && !s.sm) return NOTHING;
      let sum = sums.get(s.id);
      if (sum) return sum;
      for (const x of influences(s)) for (const [k, n] of x.numbers) { sum = sum || {}; sum[k] = (sum[k] || 0) + n; }
      sums.set(s.id, sum = sum || NOTHING);
      return sum;
    }
    const local = (s, key) => (loud || s.dyn || s.sm ? stateMods(s)[key] || 0 : 0);

    const PER_FACTORY = RULE('POWERED_FACTORY_SPEED', RULE('BASE_FACTORY_SPEED', 5)), PER_PROJECT = RULE('MAX_CIV_FACTORIES_PER_LINE', 15);  // production of a civilian factory in a day, factories on one building

    const PER_ROAD = RULE('INFRA_MAX_CONSTRUCTION_COST_EFFECT', 1) / 5;

    // No law makes the people live on nothing. Without the files of the game or the mod this is known for the ready-made world only.
    const LEAST_GOODS = RULE('MINIMUM_NUMBER_OF_FACTORIES_TAKEN_BY_CONSUMER_GOODS_PERCENT', play.readyMade ? 0.1 : 0), LEAST_WORKS = RULE('MINIMUM_NUMBER_OF_FACTORIES_TAKEN_BY_CONSUMER_GOODS_VALUE', play.readyMade ? 1 : 0);
    // Newer laws set a share that factors change; older ones and most mods add up the factors themselves.
    function consumerGoods(t) {
      const m = modifiersOf(t), f = factoriesOf(t), base = m.consumer_goods_expected_value || 0;
      const part = clamp(Math.max(LEAST_GOODS, base ? base * m.goods : m.consumer_goods_factor || 0), 0, 1);
      return { share: part, factories: Math.min(f.civ, Math.max(LEAST_WORKS, Math.floor((f.civ + f.mil) * part + 1e-9))) };
    }
    const spareFactories = (t) => Math.max(0, factoriesOf(t).civ - consumerGoods(t).factories - (t === tag ? imports() : 0) - Math.max(0, Math.round(mod(t, 'civilian_factory_use'))) - spyFactories(t) - (W.att ? attachesFrom(t) * ATTACHE.works : 0) - (W.agents ? planWorks(t) : 0));
    // Places for buildings that share them: those of the category and of scripts, then the shares of technologies and laws.
    const MOST_SLOTS = RULE('MAX_SHARED_SLOTS', 25);
    const builder = (s) => (full && s.owner ? s.owner : tag);
    function slotsOf(s) {
      if (s.made) return s.slots;
      const t = builder(s), m = stateMods(s), extra = m.local_building_slots || 0;
      return clamp(Math.floor((s.slots + extra) * (s.bf ?? 1) * (1 + mod(t, 'global_building_slots_factor') + (m.local_building_slots_factor || 0)) + mod(t, 'global_building_slots') + 1e-9), 0, MOST_SLOTS);
    }
    const sharing = [...yards].filter(([, y]) => y.shared).map(([k]) => k);
    const usedSlots = (s) => { let n = 0; for (const k of sharing) n += s.b[k] || 0; return n; };
    const queued = (id, b, shared, t = tag, at = '') => { let n = 0; for (const q of country(t).que) if (q.s === id && (shared ? (yards.get(q.b) || {}).shared && !q.was : q.b === b && (!at || q.at === at))) n += q.n; return n; };
    // How high a building may be built with what a country has researched.
    const allowedBy = (t, y) => { if (!y.tech) return 99; const { tech } = country(t); let n = 0; for (const [id, level] of y.tech) if (tech[id]) n = Math.max(n, level); return n; };
    // Why nothing more fits, for who asks: '' if something does.
    function hindrance(b, id, t = tag, at = '') {
      const y = yards.get(b), s = stateOf(id);
      if (!y || !s) return T('Bilinmeyen bina');
      if (s.no) return T('Geçilmez eyalet');
      if (!buildsFor(t, s.owner)) return T('Eyalet senin değil');
      if (s.con) return T('Eyalet işgal altında');
      if (y.coast && ground && !coastal(id)) return T('Kıyı gerekir');
      if (allowedBy(t, y) < 1) return T('Teknoloji gerekir: {0}', y.tech.map(([x]) => plain(text(x) || x)).join(', '));
      if (y.shared && slotsOf(s) - usedSlots(s) - queued(id, b, true, t) < 1) return T('Boş yapı yeri yok');
      return room(b, id, t, at) > 0 ? '' : allowedBy(t, y) < (y.max || 99) && allowedBy(t, y) < 99 ? T('Daha yükseği için yeni teknoloji gerekir') : T('En yüksek düzeyde');
    }
    // At home, and in the land of a dependency whose status says so.
    const buildsFor = (t, owner) => owner === t || (Boolean(owner) && country(owner).lord === t && mod(owner, 'can_master_build_for_us') > 0);
    // How many more levels of a building fit into a state, with what is already in the queue. at: the province
    function room(b, id, t = tag, at = '') {
      const y = yards.get(b), s = stateOf(id);
      if (!y || !s || !buildsFor(t, s.owner) || s.con || s.no) return 0;
      if (y.coast && ground && !coastal(id)) return 0;
      const most = Math.min(y.max || 99, allowedBy(t, y));
      if (y.prov) {
        const one = (p) => Math.max(0, most - inProvince(s, b, p) - queued(id, b, false, t, p));
        if (at) return one(at);
        let n = 0;
        for (const p of provincesOf(s)) if (!y.coast || byTheSea(s, p)) n = Math.max(n, one(p));
        return n;
      }
      const own = most - (s.b[b] || 0) - queued(id, b, false, t);
      return own <= 0 ? 0 : Math.max(0, Math.min(own, y.shared ? slotsOf(s) - usedSlots(s) - queued(id, b, true, t) : 99));
    }
    const TURNS = { industrial_complex: 'conversion_cost_mil_to_civ_factor', arms_factory: 'conversion_cost_civ_to_mil_factor' };
    const buildCost = (b, id, q = NOTHING, t = tag) => { const y = yards.get(b), s = stateOf(id); return q.was ? (y.conv || y.cost) * Math.max(0.1, 1 + mod(t, TURNS[b] || '')) : y.cost + (y.more || 0) * (!s ? 0 : y.prov ? inProvince(s, b, q.at || siteFor(s, b)) : s.b[b] || 0); };
    const speedKeys = once(b => [`production_speed_${b}_factor`, `state_production_speed_${b}_factor`]);
    function buildSpeed(b, id, t = tag) {
      const s = stateOf(id) || { b: NOTHING }, m = s.id === undefined ? NOTHING : stateMods(s), [mine, its] = speedKeys(b);
      return PER_FACTORY * Math.max(0.1, 1 + mod(t, 'production_speed_buildings_factor') + mod(t, mine) + (m.state_production_speed_buildings_factor || 0) + (m[its] || 0)) * (1 + (yards.get(b).fast ? PER_ROAD * (s.b.infrastructure || 0) : 0));
    }
    function order(b, id, n = 1, t = tag, at = '') {
      const y = yards.get(b), place = y && y.prov ? at || [...provincesOf(stateOf(id) || NOTHING)].filter(p => room(b, id, t, p) > 0 && (!y.coast || byTheSea(stateOf(id), p))).sort((p, q) => inProvince(stateOf(id), b, q) - inProvince(stateOf(id), b, p))[0] || '' : '';
      const fits = Math.min(n, room(b, id, t, place)), { que } = country(t), last = que.find(q => q.b === b && q.s === id && !q.was && (q.at || '') === place);
      if (fits <= 0) return 0;
      if (last) last.n += fits; else que.push({ b, s: id, n: fits, p: 0, ...(place ? { at: place } : {}) });
      return fits;
    }
    // A civilian factory becomes an arms factory, or the other way round: it keeps its place.
    const turnsInto = (b) => ({ industrial_complex: 'arms_factory', arms_factory: 'industrial_complex' })[b] || '';
    const turning = (id, b, t = tag) => country(t).que.reduce((n, q) => n + (q.s === id && q.was === b ? q.n : 0), 0);
    function convert(b, id, n = 1, t = tag) {
      const to = turnsInto(b), s = stateOf(id);
      if (!to || !s || s.owner !== t || s.con || !yards.get(to)) return 0;
      const fits = Math.min(n, (s.b[b] || 0) - turning(id, b, t), (yards.get(to).max || 99) - (s.b[to] || 0) - queued(id, to, false, t)), { que } = country(t), last = que.find(q => q.b === to && q.s === id && q.was);
      if (fits <= 0) return 0;
      if (last) last.n += fits; else que.push({ b: to, s: id, n: fits, p: 0, was: b });
      return fits;
    }
    // In the laboratory everything in the queue stands the next day, and nothing is ever short.
    function finishWorks(c, t, only = null) {
      const list = c.que;
      c.que = only ? list.filter(q => String(q.s) !== String(only)) : [];
      for (const q of list) {
        const s = stateOf(q.s);
        if (only && String(q.s) !== String(only)) continue;
        if (!s || !buildsFor(t, s.owner) || !yards.has(q.b)) continue;
        const n = q.was ? Math.min(q.n, s.b[q.was] || 0) : q.n;
        if (!n) continue;
        if (q.was) buildUp(q.s, q.was, -n);
        buildUp(q.s, q.b, n, q.at);
        note('build', T('Yapıldı: {0} ({1})', buildingName(q.b), plain(stateName(q.s))));
      }
    }
    function plenty(c) { c.pp = Math.max(c.pp, 1000); c.cp = Math.max(c.cp, 150); c.xp = c.xp.map(n => Math.max(n, 500)); }
    function construct(c, t = tag, days = 1) {
      let left = spareFactories(t);
      for (let i = 0; i < c.que.length && left > 0; i++) {
        const q = c.que[i], n = Math.min(left, PER_PROJECT), s = stateOf(q.s);
        if (!s || !buildsFor(t, s.owner) || !yards.has(q.b) || (q.was && !s.b[q.was])) { c.que.splice(i--, 1); continue; }
        if (s.con) continue;  // occupied: it waits
        left -= n;
        q.p += n * buildSpeed(q.b, q.s, t) * days;
        const cost = buildCost(q.b, q.s, q, t);
        if (q.p < cost) continue;
        q.p -= cost;
        if (q.was) buildUp(q.s, q.was, -1);
        buildUp(q.s, q.b, 1, q.at);
        if (t === tag) note('build', T('Yapıldı: {0} ({1})', buildingName(q.b), plain(stateName(q.s))));
        if (--q.n <= 0) c.que.splice(i--, 1);
      }
    }
    // Civilian factories first, arms from 1938 on or in a war; roads where nothing else fits.
    function planBuilding(t = tag) {
      const c = country(t), own = ownedBy(t);
      if (c.que.length >= Math.ceil(spareFactories(t) / PER_PROJECT) || !own.length) return;
      const wanted = [(t === tag ? W.day >= ARMS_FROM || c.wars.length : armsFirst(t, c)) ? 'arms_factory' : 'industrial_complex', 'infrastructure'];
      for (const b of wanted) {
        let best = null, top = -1;
        for (const id of own) {
          // Whether there is room is asked last, and only where it could be the best place.
          const s = stateOf(id), roads = (s.b.infrastructure || 0) * 10, base = (s.cores.includes(t) ? 100 : 0) + (b === 'infrastructure' ? s.slots - roads : roads);
          if (base + (b === 'infrastructure' ? 0 : 9) <= top) continue;
          const score = b === 'infrastructure' ? base : base + Math.min(9, slotsOf(s) - usedSlots(s));
          if (score > top && room(b, id, t) >= 1) { top = score; best = id; }
        }
        if (best !== null) { order(b, best, 1, t); return; }
      }
    }
    const ARMS_FROM = dayOf('1938.1.1');
    // The others arm as they are ruled: dictatorships early, democracies late, and everybody once the shooting starts.
    const ARMS = { f: 0.6, c: 0.5, d: 0.28, n: 0.35 };
    function armsFirst(t, c) {
      const f = factoriesOf(t), kind = natureOf(t), late = W.day >= ARMS_FROM ? 0.05 : 0;
      return f.mil < (f.mil + f.civ) * (c.wars.length ? 0.6 : ARMS[kind] + late + (kind === 'd' ? W.threat / 400 : 0));
    }

    const PER_LEVEL = RULE('INFRASTRUCTURE_RESOURCE_BONUS', 0);  // more of everything for each level of the roads
    // What a state gives of a resource: what lies there, more of it from modifiers, and then the shares.
    function depositOf(s, k) {
      const m = stateMods(s), base = (s.r && s.r[k]) || 0, add = (m[`state_resource_${k}`] || 0) + (m[`temporary_state_resource_${k}`] || 0) - (m[`state_resource_cost_${k}`] || 0);
      const factor = (m.state_resources_factor || 0) + (m.local_resources_factor || 0) + (m[`state_resources_${k}_factor`] || 0), roads = (PER_LEVEL + (m.local_resource_gain_efficiency_per_infrastructure || 0)) * (s.b.infrastructure || 0);
      return { base, add, factor, roads, all: Math.max(0, (base + add) * Math.max(0, 1 + factor + roads)) };
    }
    // Who digs a resource of a state: who holds it, unless the right was given to a country that is still there.
    function digger(s, k, h) { const t = s.rg && (s.rg[k] || s.rg['*']); return t && t !== h && exists(t) !== false ? t : h; }
    const wideResources = resourceNames.map(k => [k, `country_resource_${k}`, `country_resource_cost_${k}`]);  // what a country gets without digging for it
    function resourcesOf(t) {
      if (countedAt !== moves) recount();
      const known = riches.get(t);
      if (known) return known;
      const sum = {}, c = country(t), m = 1 + mod(t, 'local_resources_factor');
      for (const id of heldBy(t)) {
        const s = stateOf(id), { owner } = s, share = owner === t ? underRule(s, t) : underForce(s) * 2;
        if (!PER_LEVEL && !s.rg && stateMods(s) === NOTHING) for (const k in s.r) sum[k] = (sum[k] || 0) + s.r[k] * share;
        else for (const k of resourceNames) { const n = s.rg && digger(s, k, t) !== t ? 0 : depositOf(s, k).all; if (n) sum[k] = (sum[k] || 0) + n * share; }
        for (const b in c.brs || NOTHING) if (s.b[b]) for (const k in c.brs[b]) sum[k] = (sum[k] || 0) + c.brs[b][k] * sound(s, b) * share;
      }
      if (W.rg) for (const id in W.s) {
        const s = W.s[id], h = s.rg ? holder(s.id) : t;
        if (h !== t) for (const k of resourceNames) if (digger(s, k, h) === t) { const n = depositOf(s, k).all; if (n) sum[k] = (sum[k] || 0) + n * underRule(s, h); }
      }
      for (const k in sum) sum[k] = Math.floor(sum[k] * Math.max(0, m + mod(t, `local_resources_${k}_factor`)));
      for (const k in c.res) sum[k] = (sum[k] || 0) + c.res[k];
      for (const [k, more, less] of wideResources) { const n = mod(t, more) - mod(t, less); if (n) sum[k] = Math.max(0, Math.floor((sum[k] || 0) + n + 1e-9)); }
      riches.set(t, sum);
      return sum;
    }
    // Every civilian factory that is given for trade brings this much of a resource. What the others sell is not
    // simulated: it is taken to be half of what lies in their states, which is what the usual trade law gives.
    const PER_TRADE = 8, SOLD = 0.5;
    let subjectsAt = -1, subjectsPay = 1;
    const perTrade = () => Math.max(1, Math.floor((PER_TRADE + Math.floor(mod(tag, 'resource_trade_cost_bonus_per_factory'))) * fromSubjects()));  // what one factory buys
    // Dependencies sell to their overlord for fewer factories: how much more one factory brings, by the part of what is dug abroad that is theirs.
    function fromSubjects() {
      if (subjectsAt === moves) return subjectsPay;
      let all = 0, own = 0;
      for (const id of baseStates.keys()) {
        const s = stateOf(id);
        if (!s.r || s.owner === tag || !s.owner) continue;
        let n = 0;
        for (const k in s.r) n += s.r[k];
        all += n;
        const less = country(s.owner).lord === tag ? mod(s.owner, 'overlord_trade_cost_factor') : 0;
        own += less ? n / Math.max(0.2, 1 + less) : n;
      }
      subjectsAt = moves;
      return subjectsPay = all ? own / all : 1;
    }
    const imports = (c = country(tag)) => { let n = 0; for (const k in c.imp) n += c.imp[k]; return n; };
    const refuses = (a, b) => { const x = peek(a), y = peek(b); return Boolean((x && x.emb && x.emb[b]) || (y && y.emb && y.emb[a])); };  // no trade under an embargo
    function market(resource) {
      let n = 0;
      for (const id of baseStates.keys()) { const s = stateOf(id); if (s.r && s.r[resource] && s.owner !== tag && !country(tag).wars.includes(s.owner) && !refuses(s.owner, tag)) n += s.r[resource] * (country(s.owner).lord === tag ? Math.max(0, 1 + mod(s.owner, 'extra_trade_to_overlord_factor')) : 1); }
      return Math.floor(n * SOLD * Math.max(0, 1 + mod(tag, 'trade_opinion_factor') * 0.5));  // who is liked is sold more
    }
    function trade(resource, step) {
      const c = country(tag), now = c.imp[resource] || 0, n = now + step;
      if (n < 0 || (step > 0 && (spareFactories(tag) < step || (n - 1) * perTrade() >= market(resource)))) return false;
      if (n) c.imp[resource] = n; else delete c.imp[resource];
      worked = null;
      return true;
    }
    // What the factories can use: the trade law sends a part abroad.
    function supplies() {
      const all = { ...resourcesOf(tag) }, kept = 1 - clamp(mod(tag, 'min_export'), 0, 1), { imp } = country(tag);
      for (const k in all) all[k] = Math.floor(all[k] * kept + 1e-9);
      const part = arrives();
      for (const k in imp) all[k] = (all[k] || 0) + Math.floor(Math.min(imp[k] * perTrade(), market(k)) * part);
      return all;
    }

    /* ----- production: equipment and what is in stock */

    const LINE_SPEED = { mil: RULE('BASE_FACTORY_SPEED_MIL', 4.5), nav: RULE('BASE_FACTORY_SPEED_NAV', 2.5) };
    const LINE_MAX = { mil: RULE('MAX_MIL_FACTORIES_PER_LINE', 150), nav: RULE('DEFAULT_MAX_NAV_FACTORIES_PER_LINE', RULE('MAX_NAV_FACTORIES_PER_LINE', 15)) };
    // Transports, great ships and floating harbours have limits of their own where the rules name them.
    const NAV_LINES = [[/^convoy/, 'CONVOY'], [/^ship_hull_(?:heavy|super_heavy|carrier|cruiser)|^(?:battleship|battle_cruiser|carrier|SH_battleship|heavy_cruiser)/, 'CAPITAL_SHIP'], [/^floating_harbor/, 'FLOATING_HARBOR']].map(([test, k]) => [test, RULE(`${k}_MAX_NAV_FACTORIES_PER_LINE`, 0)]).filter(x => x[1]);
    const lineMost = (g) => (g.kind === 'nav' && (NAV_LINES.find(x => x[0].test(g.of) || x[0].test(g.id)) || NONE)[1]) || LINE_MAX[g.kind];
    const LINE_START = RULE('BASE_FACTORY_START_EFFICIENCY_FACTOR', 10) / 100, LINE_TOP = RULE('BASE_FACTORY_MAX_EFFICIENCY_FACTOR', 50) / 100;
    const LINE_GAIN = RULE('BASE_FACTORY_EFFICIENCY_GAIN', 1), LACK = Math.abs(RULE('PRODUCTION_RESOURCE_LACK_PENALTY', -0.05));
    const parts = new Map(), gear = new Map();  // modules of designs; every kind of equipment
    for (const [id, e] of Object.entries(play.equipment || {})) if (e.mod) parts.set(id, e);
    // A model has what it does not say itself from the one before it, and at last from its archetype.
    function inherited(id, key) {
      for (let e = play.equipment[id], n = 0; e && n < 12; e = play.equipment[e.from || (e.of !== id ? e.of : '')], n++) if (e[key] !== undefined) return e[key];
      return undefined;
    }
    for (const [id, e] of Object.entries(play.equipment || {})) {
      if (e.mod) continue;
      let of = e.of;
      for (let at = e.from, n = 0; !of && at && n < 12; n++) { of = (play.equipment[at] || {}).of; at = (play.equipment[at] || {}).from; }
      gear.set(id, { id, of: of || id, year: e.year || 0, cost: inherited(id, 'cost') || 0, res: inherited(id, 'res') || {}, kind: inherited(id, 'sea') ? 'nav' : 'mil', made: !e.arch && !e.no, on: Boolean(e.on), like: e.like || id, when: e.if || '', design: Boolean(inherited(id, 'parts')) });
    }
    const kinds = new Set([...gear.values()].flatMap(g => [g.id, g.of]));  // what a script can ask for
    // Designs of the country are kept with the game: type#name.
    function gearOf(id) {
      const g = gear.get(id);
      if (g) return g;
      const own = country(tag).own[id], base = own && gear.get(own.of);
      return base ? { ...base, id, cost: own.cost, res: own.res, name: own.name, base: own.of } : null;
    }
    const gearName = (id) => { const g = gearOf(id); return g && g.name ? g.name : plain(text(`${tag}_${id}`) || text(id)) || id.replace(/_/g, ' '); };
    const givers = new Map();
    for (const [id, t] of Object.entries(play.techs || {})) for (const g of t.gives || []) (givers.get(g) || givers.set(g, []).get(g)).push(id);
    const canMake = once(id => conditions(parse(gear.get(id).when)));
    let onOffer = null;  // models that the technologies allow
    function makeable() {
      const { tech, own } = country(tag);
      if (!onOffer) {
        const { eq } = labOf(tag), { lic } = country(tag), known = (g) => g.made && g.cost > 0 && (g.on || eq[g.id] || (lic && Object.keys(lic).some(k => k === g.id || k === g.of)) || (givers.get(g.id) || givers.get(g.like) || NONE).some(t => tech[t]));
        const bases = new Set(Object.values(own).map(o => o.of));
        onOffer = [...gear.values()].filter(g => known(g) && !bases.has(g.id)).map(g => g.id);
        for (const id in own) if (gear.has(own[id].of) && own[id].cost > 0 && (own[id].free || known(gear.get(own[id].of)))) onOffer.push(id);
      }
      const x = self();
      return onOffer.map(gearOf).filter(g => g && (!g.when || canMake(g.base || g.id)(x) !== false));
    }
    // An amount of a model or of all models of an archetype.
    const isKind = (id, kind) => { if (id === kind) return true; const g = gearOf(id); return Boolean(g) && (g.of === kind || g.base === kind); };
    const inStock = (c, kind) => { let n = 0; for (const id in c.stock) if (isKind(id, kind)) n += c.stock[id]; return n; };
    function takeStock(c, kind, n) {
      let left = n;
      for (const id of Object.keys(c.stock).filter(k => isKind(k, kind)).sort((a, b) => ((gearOf(b) || {}).year || 0) - ((gearOf(a) || {}).year || 0))) {
        const some = Math.min(left, c.stock[id]);
        c.stock[id] -= some; left -= some;
        if (!c.stock[id]) delete c.stock[id];
        if (left <= 0) break;
      }
      return n - left;
    }
    function putStock(c, id, n) { if (n < 0) takeStock(c, id, -n); else if (n > 0) c.stock[id] = (c.stock[id] || 0) + n; }

    // What each line does today: how many of its factories exist, what it lacks and how much it makes.
    // It is worked out again only when the factories, the resources, the modifiers or the lines have changed.
    let worked = null;
    // In steps, so that the lines are not worked out anew for every bomb and every ship.
    const bombed = (c) => Math.round(c.hurt * 50) / 50;
    let landed = 1, landedDay = -1;
    function arrives() { if (landedDay !== W.day) { landedDay = W.day; landed = country(tag).wars.length ? Math.round(carried(tag) * 20) / 20 : 1; } return landed; }
    function lineWork(c = country(tag)) {
      const f = factoriesOf(tag), all = resourcesOf(tag), m = modifiersOf(tag);
      if (!worked || worked.f !== f || worked.all !== all || worked.m !== m || worked.wars !== c.wars.length || worked.hurt !== bombed(c) || worked.arrives !== arrives()) worked = { f, all, m, wars: c.wars.length, hurt: bombed(c), arrives: arrives(), lines: shareOut(c, f, m) };
      const { lines } = worked;
      for (let i = 0; i < lines.length; i++) lines[i].ic = lines[i].rate * (lines[i].g.kind === 'nav' ? 1 : c.lines[i].f);
      return lines;
    }
    function shareOut(c, f, m) {
      const left = { mil: f.mil, nav: f.nav }, have = supplies(), top = topEfficiency();
      const more = { mil: Math.max(0, 1 + (m.industrial_capacity_factory || 0)), nav: Math.max(0, 1 + (m.industrial_capacity_dockyard || 0)) };
      return c.lines.map((l) => {
        const g = gearOf(l.e), n = Math.min(l.n, left[g.kind]), lack = {}, by = makersPart(l) || NOTHING, most = clamp(top + (by.production_efficiency_cap_factor || 0), 0.1, 1);
        let short = 0;
        if (l.f > most) l.f = most;  // what raised the limit may be gone
        left[g.kind] -= n;
        for (const r in g.res) {
          const want = g.res[r] * n * Math.max(0, 1 + (by.production_resource_need_factor || 0)), got = Math.min(want, Math.max(0, have[r] || 0));
          have[r] = (have[r] || 0) - got;
          if (want > got) { lack[r] = want - got; short += want - got; }
        }
        const penalty = n ? clamp(short / n * LACK * (1 + (m.production_lack_of_resource_penalty_factor || 0)), 0, 1) : 0;
        return { g, n, lack, penalty, rate: n * LINE_SPEED[g.kind] * Math.max(0, more[g.kind] + (by.production_capacity_factor || 0)) * (1 - penalty) * (1 - bombed(c)), ic: 0, cost: priceNow(tag, g, by.production_cost_factor || 0), top: most, learns: Math.max(0, 1 + (by.production_efficiency_gain_factor || 0)) };
      });
    }
    const topEfficiency = () => clamp(LINE_TOP + mod(tag, 'production_factory_max_efficiency_factor'), 0.1, 1);
    const firstEfficiency = () => clamp(LINE_START + mod(tag, 'production_factory_start_efficiency_factor'), 0.01, topEfficiency());
    function makeDay(c) {
      const work = lineWork(c), gain = LINE_GAIN * Math.max(0, 1 + mod(tag, 'production_factory_efficiency_gain_factor'));
      for (let i = 0; i < work.length; i++) {
        const l = c.lines[i], { g, n, ic, cost, top, learns } = work[i];
        l.p += ic;
        const made = Math.floor(l.p / cost + 1e-9);
        if (made > 0) {
          l.p -= made * cost;
          c.stock[l.e] = (c.stock[l.e] || 0) + made;
          if (g.cost >= 100) note('build', T('Yapıldı: {0}', `${gearName(l.e)}${made > 1 ? ` ×${made}` : ''}`));
        }
        if (n && g.kind === 'mil' && l.f < top) l.f = Math.min(top, l.f + 0.001 * gain * learns * top * top / l.f);
        if (l.m && ic && orgsOf(tag).includes(l.m)) fund(tag, l.m, ic * ESTIMATE.fromMade * orgStat(tag, l.m, 'funds_gain_factor'));
      }
    }
    const busyLines = (kind) => { let n = 0; for (const l of country(tag).lines) if (gearOf(l.e).kind === kind) n += l.n; return n; };
    // A line that changes to another model of the same kind keeps a part of what it has learned.
    const keptEfficiency = (l) => clamp(Math.max(firstEfficiency(), l.f * clamp(mod(tag, 'line_change_production_efficiency_factor'), 0, 1)), 0.01, topEfficiency());
    function makeLine(id, n = 1, at = 0) {
      const c = country(tag), g = gearOf(id);
      if (!g || !(g.cost > 0)) { problem(T('Maliyeti bilinmediği için üretilemiyor: {0}', id)); return false; }
      const same = c.lines.find(l => l.e === id);
      if (same) return sizeLine(c.lines.indexOf(same), same.n + n);
      c.lines.push({ e: id, n: Math.max(0, n), f: at ? Math.min(at, topEfficiency()) : firstEfficiency(), p: 0 });
      worked = null;
      return true;
    }
    // New factories on a line begin with little efficiency, which lowers the average.
    function sizeLine(i, n) {
      const l = country(tag).lines[i];
      if (!l) return false;
      const now = clamp(n, 0, lineMost(gearOf(l.e)));
      if (now > l.n) l.f = (l.f * l.n + firstEfficiency() * (now - l.n)) / now;
      l.n = now;
      worked = null;
      return true;
    }
    // The newest model of each kind, most factories where the divisions need it.
    // What the computer spends on the air force, of what the army needs, and how it shares out the dockyards.
    const AIR_PART = [0, 0.2, 0.1, 0.08], SEA_PART = [0, 0.25, 0.4, 0.25, 0.1];
    const newestOf = (list, sort) => { const best = []; for (const g of list) { const k = sort(g); if (k > 0 && (!best[k] || g.year > best[k].year || (g.year === best[k].year && g.cost < best[k].cost))) best[k] = g; } return best; };
    function planesWanted(list, army, mil) {
      const out = new Map(), best = newestOf(list, g => (g.kind === 'mil' && isPlane(g.base || g.id) ? planeSort(g.base || g.id) : 0));
      for (let k = 1; k < 4; k++) if (best[k] && mil >= [0, 5, 10, 14][k]) out.set(best[k], AIR_PART[k] * (army || 1) / 0.62);
      return out;
    }
    function shipsWanted(list, nav) {
      const out = new Map(), best = newestOf(list, g => (g.kind === 'nav' ? shipSort(g.base || g.id) : 0)), short = country(tag).wars.length && ownForces().boats < boatsNeeded() ? 6 : 1;
      for (let k = 1; k < 5; k++) if (best[k] && nav >= [0, 8, 1, 3, 2][k]) out.set(best[k], SEA_PART[k] * (k === 4 ? short : 1));
      return out;
    }
    function planMaking() {
      const c = country(tag), f = factoriesOf(tag), offer = makeable(), sign = `${f.mil} ${f.nav} ${offer.length} ${Math.floor(W.day / 60)}`;
      if ((!f.mil && !f.nav) || c.planned === sign) return;  // every change of a line costs efficiency
      c.planned = sign;
      worked = null;
      const newest = new Map(), need = {};
      for (const g of offer) { const best = newest.get(g.of); if (!best || g.year > best.year || (g.year === best.year && g.name)) newest.set(g.of, g); }
      // Weapons for the divisions there are most of; what already lies in store for the next ones is made less.
      const all = divisions(c), next = 8 + f.mil / 2;
      for (const name in c.tpl) { if (c.tpl[name].by) continue; const x = needOf(name), part = all ? 0.15 + 0.85 * (c.div[name] || 0) / all : 1; for (const kind in x.gear) need[kind] = (need[kind] || 0) + x.gear[kind] * part; }
      for (const kind in need) need[kind] *= ((newest.get(kind) || {}).cost || 1) * (inStock(c, kind) < need[kind] ? 2 : clamp(1 - inStock(c, kind) / (need[kind] * next), 0.06, 1));  // the kind itself has no price, its newest model has
      const air = planesWanted(newest.values(), Object.values(need).reduce((n, x) => n + x, 0), f.mil), sea = shipsWanted(newest.values(), f.nav);
      for (const kind of ['mil', 'nav']) {
        const list = [...newest.values()].filter(g => g.kind === kind).map((g, i) => ({ g, w: need[g.of] || air.get(g) || sea.get(g) || (kind === 'mil' && i === 0 ? 0.001 : 0) })).filter(x => x.w).sort((a, b) => b.w - a.w).slice(0, kind === 'nav' ? 4 : 11);
        const sum = list.reduce((n, x) => n + x.w, 0);
        let left = f[kind];
        for (const [i, x] of list.entries()) { x.n = clamp(i === list.length - 1 ? left : Math.round(f[kind] * x.w / sum), 1, Math.min(gearOf(x.e) ? lineMost(gearOf(x.e)) : LINE_MAX[kind], Math.max(1, left - (list.length - 1 - i)))); if (x.n > left) x.n = left; left -= x.n; }
        for (const x of list) {
          const same = c.lines.findIndex(l => l.e === x.g.id), at = same < 0 ? c.lines.findIndex(l => gearOf(l.e).of === x.g.of) : same;
          if (at < 0) { if (x.n) makeLine(x.g.id, x.n); continue; }
          if (c.lines[at].e !== x.g.id) c.lines[at] = { e: x.g.id, n: c.lines[at].n, f: keptEfficiency(c.lines[at]), p: 0 };
          if (c.lines[at].n !== x.n) sizeLine(at, x.n);
        }
        c.lines = c.lines.filter(l => gearOf(l.e).kind !== kind || list.some(x => x.g.id === l.e && x.n));
      }
    }
    function design(v, x) {  // a design from a script: its modules change the price
      const of = get(v, 'type', ''), name = get(v, 'name', '') || of, base = gear.get(of), c = here(x);
      if (!base || c !== country(tag)) return;
      let { cost } = base, times = 1;
      const res = { ...base.res };
      for (const e of get(v, 'modules', []) || []) {
        const p = parts.get(e.v);
        if (!p) continue;
        cost += p.cost || 0; times += p.times || 0;
        for (const r in p.res) res[r] = (res[r] || 0) + p.res[r];
      }
      c.own[`${of}#${name}`] = { of, name: plain(text(name) || name), cost: Math.max(0.01, cost * times), res, free: get(v, 'allow_without_tech') === 'yes' ? 1 : 0 };
      onOffer = worked = null;
    }

    /* ----- the army: templates, divisions and training */

    const units = play.units || {}, orders = play.orders || {};
    const armyKnown = Object.keys(units).length > 0 || Object.keys(orders).length > 0;
    const count = (list) => { const n = {}; for (const e of list || []) if (e.k) n[e.k] = (n[e.k] || 0) + 1; return n; };
    function template(v, x) { const name = get(v, 'name', ''); if (name) { here(x).tpl[name] = { r: count(get(v, 'regiments', [])), s: count(get(v, 'support', [])) }; mights.clear(); } }
    const ELITES = { marine: 'marines_special_forces_contribution_factor', mountaineers: 'mountaineers_special_forces_contribution_factor', paratrooper: 'paratroopers_special_forces_contribution_factor', ranger: 'rangers_special_forces_contribution_factor' };
    const eliteWeight = (id) => { for (const k in ELITES) if (id.startsWith(k)) return Math.max(0, 1 + mod(tag, ELITES[k])); return 1; };
    function needOf(name, c = country(tag)) {
      const t = c.tpl[name] || { r: {}, s: {} }, out = { mp: 0, days: 0, gear: {}, size: 0, elite: 0 };
      for (const list of [t.r, t.s]) for (const id in list) {
        const u = units[id];
        if (!u) continue;
        out.mp += (u.mp || 0) * list[id];
        out.days = Math.max(out.days, u.days || 0);
        if (list === t.r) { out.size += list[id]; if (sortsOf(id).includes('special_forces')) out.elite += list[id] * eliteWeight(id); }
        for (const k in u.need) out.gear[k] = (out.gear[k] || 0) + u.need[k] * list[id];
      }
      return out;
    }
    const divisions = (c = country(tag)) => { let n = 0; for (const k in c.div) n += c.div[k]; return n; };
    // A division is of a type if at least half of its battalions are: the game goes by the battalion that counts most, which its files do not say.
    function isOfType(t, k, type) {
      const { r = NOTHING } = unitsIn(t, k);
      let all = 0, n = 0;
      for (const u in r) { all += r[u]; if (inKind(u, type)) n += r[u]; }
      return n > 0 && n * 2 >= all;
    }
    const countOf = (t, list, only, not = NONE) => { let n = 0; for (const k in list) if ((!only.length || only.some(x => isOfType(t, k, x))) && !not.some(x => isOfType(t, k, x))) n += list[k]; return n; };
    const armyOfType = (t, type) => (t === tag ? countOf(t, country(tag).div, [type]) : Object.values(country(t).arm || NOTHING).reduce((n, a) => n + countOf(t, a.d, [type]), 0));
    const armySize = (c) => { const t = landlord(c); return t === tag ? (armyKnown && !country(tag).lost ? divisions() : null) : sure(t) && warKnown ? divisionsOf(t) : null; };
    function deploy(name) {  // the units of a file in history/units
      const o = orders[name];
      if (!o) { problem(T('Ordu dosyası bulunamadı: {0}', name)); return false; }
      const x = self(), c = country(tag);
      for (const body of o.templates) template(parse(body), x);
      for (const t in o.divisions) c.div[t] = (c.div[t] || 0) + o.divisions[t];
      for (const id in warKnown ? o.at : NONE) { const at = holder(Number(id)) === tag ? Number(id) : chief(tag); if (at) post(tag, at, o.at[id], 1, 1, 10); }
      // Planes and ships of a known model go into stock, the others are only counted.
      const wing = splitPlanes(o.planes, (id, n) => gear.has(id) && !putStock(c, id, n)), navy = splitShips(o.ships, (id, n) => { const g = oldShip(id); return g && !putStock(c, g, n); });
      if (wing.some(Boolean)) c.wing = wing.map((n, i) => n + (c.wing || EMPTY)[i]);
      if (navy.some(Boolean)) c.navy = navy.map((n, i) => n + (c.navy || EMPTY)[i]);
      if (o.run) effects(parse(o.run))(x);
      return true;
    }
    // The army of the start: without its file the number of divisions stays unknown.
    function firstArmy(c, list) { for (const kind in list) if (deploy(list[kind]) === false && kind === 'set_oob') c.lost = 1; }
    // Divisions that are dismissed, those in training too. Disbanded ones give back their men and weapons.
    function disband(c, name, back) {
      for (const t in c.div) {
        if (name && t !== name) continue;
        const need = back ? needOf(t, c) : { mp: 0, gear: {} };
        c.mp += need.mp * c.div[t];
        for (const k in need.gear) putStock(c, k, need.gear[k] * c.div[t]);
        delete c.div[t];
        checked = -1;
      }
      for (const t of c.trn) if (back && (!name || t.t === name)) { c.mp += needOf(t.t, c).mp * t.n; for (const id in t.got) putStock(c, id, t.got[id]); }
      c.trn = c.trn.filter(t => name && t.t !== name);
      if (!name) delete c.lost;
    }
    const trainingDays = (need) => Math.max(1, Math.round((need.days || 90) * Math.max(0.1, 1 + mod(tag, 'training_time_factor') + mod(tag, 'training_time_army_factor') + (need.elite ? mod(tag, 'special_forces_training_time_factor') : 0))));
    // Only so many battalions may be special forces: a part of the army, and at least a few.
    const ELITE_PART = RULE('SPECIAL_FORCES_CAP_BASE', 0.05), ELITE_LEAST = RULE('SPECIAL_FORCES_CAP_MIN', 24);
    function eliteRoom(c = country(tag)) {
      let all = 0, some = 0;
      const count = (name, n) => { const x = needOf(name, c); all += x.size * n; some += x.elite * n; };
      for (const k in c.div) count(k, c.div[k]);
      for (const t of c.trn) count(t.t, t.n);
      const cap = Math.floor(Math.max(ELITE_LEAST + mod(tag, 'special_forces_min'), all * ELITE_PART * Math.max(0, 1 + mod(tag, 'special_forces_cap'))) + mod(tag, 'special_forces_cap_flat') + 1e-9);
      return { used: some, cap, left: Math.max(0, cap - some) };
    }
    function train(name, n = 1) {
      const c = country(tag), need = needOf(name);
      if (!c.tpl[name] || c.tpl[name].by || n < 1 || manpower(tag) < need.mp * n) return false;
      if (need.elite && need.elite * n > eliteRoom(c).left) return false;
      c.mp -= need.mp * n;
      const same = c.trn.find(t => t.t === name && !t.d);
      if (same) same.n += n; else c.trn.push({ t: name, n, d: 0, got: {} });
      return true;
    }
    function untrain(i) {
      const c = country(tag), [t] = c.trn.splice(i, 1);
      if (!t) return;
      c.mp += needOf(t.t).mp * t.n;
      for (const id in t.got) putStock(c, id, t.got[id]);
    }
    // Recruits wait for their weapons, and join the army when they have them and their days are over.
    function trainDay(c) {
      for (let i = 0; i < c.trn.length; i++) {
        const t = c.trn[i], need = needOf(t.t), days = trainingDays(need);
        let ready = true;
        for (const k in need.gear) {
          let have = 0;
          for (const id in t.got) if (isKind(id, k)) have += t.got[id];
          let want = need.gear[k] * t.n - have;
          for (const id of want > 0 ? Object.keys(c.stock) : NONE) {
            if (!isKind(id, k)) continue;
            const some = Math.min(want, c.stock[id]);
            t.got[id] = (t.got[id] || 0) + some; want -= some;
            if (!(c.stock[id] -= some)) delete c.stock[id];
          }
          if (want > 0) ready = false;
        }
        if (t.d < days) t.d++;
        if (t.d < days || !ready) continue;
        c.trn.splice(i--, 1);
        c.div[t.t] = (c.div[t.t] || 0) + t.n;
        muster();
        note('army', T('Göreve hazır: {0}', `${t.t}${t.n > 1 ? ` ×${t.n}` : ''}`));
      }
    }
    /* What the computer is told to want: the mod's own files in common/ai_strategy, looked at once a week, and add_ai_strategy.
       Kept as sums by `type@id`. */
    const strategies = Object.values(play.strategies || {}).map((body) => {
      const ast = parse(body), told = all(ast, 'ai_strategy').map(({ v }) => [`${get(v, 'type', '')}@${get(v, 'id', get(v, 'tag', ''))}`, number(get(v, 'value', '0'))]);
      return { may: conditions(get(ast, 'allowed', [])), on: conditions(get(ast, 'enable', [])), told };
    });
    const wishes = new Map();
    function plansFor(t) {
      const known = wishes.get(t), week = Math.floor(W.day / 7), own = country(t).ai || NONE;
      if (known && known.week === week && known.own === own) return known.sums;
      const sums = {}, was = looking;
      looking = true;
      for (const s of strategies) { const c = self(t); if (s.may(c) === true && s.on(c) === true) for (const [k, n] of s.told) sums[k] = (sums[k] || 0) + (valueOf(n, c) || 0); }
      looking = was;
      for (const [k, n] of own) sums[k] = (sums[k] || 0) + n;
      wishes.set(t, { week, own, sums });
      return sums;
    }
    const aimFor = (t, kind, id = 'infantry') => (strategies.length || country(t).ai ? plansFor(t)[`${kind}@${id}`] || 0 : 0);
    // Above zero it wants to fight another country, below zero it wants its friendship.
    const spite = (t, x) => (strategies.length || country(t).ai ? ['conquer', 'antagonize', 'declare_war', 'contain', 'prepare_for_war'].reduce((n, k) => n + aimFor(t, k, x), 0) - ['alliance', 'befriend', 'protect', 'support', 'dont_defend_ally_borders'].reduce((n, k) => n + aimFor(t, k, x), 0) : 0);
    // How large an army the computer wants, against the usual size: its strategies and its spirits say so.
    const WISHED = RULE('WANTED_UNITS_INDUSTRY_FACTOR', 0.4) / 0.4, MOST_WISHED = Math.min(400, RULE('WANTED_UNITS_MAX_WANTED_CAP', 400));
    const wishFor = (t) => WISHED * Math.max(0, 1 + mod(t, 'ai_desired_divisions_factor')) * (aimFor(t, 'build_army') <= -100 ? 0 : clamp(1 + aimFor(t, 'build_army') / 200, 0, 3));
    function planArmy() {
      const c = country(tag), names = Object.keys(c.tpl).filter(k => !c.tpl[k].by);
      if (c.trn.length || !names.length) return;
      const name = names.reduce((a, b) => ((c.div[b] || 0) > (c.div[a] || 0) ? b : a)), need = needOf(name), { mil } = factoriesOf(tag), most = Math.floor((12 + 3 * mil) * wishFor(tag)) - divisions(c);
      if (!need.mp || most < 1) return;
      // As many as the store can arm, but not all of it: the front needs weapons too.
      const armed = Math.min(...Object.keys(need.gear).map(k => inStock(c, k) / need.gear[k])), n = Math.min(most, Math.ceil(mil / (c.wars.length ? 4 : 8)), Math.floor(manpower(tag) / need.mp / 2), Math.max(armed >= 0.5 ? 1 : 0, Math.floor(armed * 0.7)));
      if (n > 0) train(name, need.elite ? Math.min(n, Math.floor(eliteRoom(c).left / need.elite)) : n);
    }

    /* ----- war: the ground, what a division is worth, supply, battles

       An army stands in states. All divisions of a country in one state are one stack: how many of each template, how
       organised (o) and how complete (h) they are, both from 0 to 1, and how many days they have been there (g), which
       lets them dig in and plan. Battles are fought for whole states, with the game's own formula: attacks above the
       defence of the other side hit more often, and hits cost organisation and strength. Whoever has no organisation
       left gives way. Only countries at war are looked at, so peace costs nothing. */

    const warKnown = statesKnown && options.war !== false;
    const nations = new Map();   // tag -> how the country stands at the start
    const lumps = play.armies || {};
    const NAMELESS = '';         // the template of a country whose army is not known
    let pacts = 0;               // grows when a war, an alliance or an overlord changes

    function readNations(start) {
      nations.clear();
      plainNow.clear(); firsts.clear(); staffs.clear();
      for (const t in play.nations || {}) {
        const all = {};
        for (const [date, facts] of play.nations[t]) if (!date || dayOf(date) <= start) for (const k in facts) all[k] = isList(facts[k]) && isList(all[k]) ? [...all[k], ...facts[k]] : facts[k];
        // A country that comes to the map later has the government that its file gives it then.
        if (!all.gov) { const later = play.nations[t].find(x => x[1].gov); if (later) { all.gov = later[1].gov; if (!all.pop) all.pop = later[1].pop; } }
        nations.set(t, all);
      }
      if (W && W.c) for (const t in W.c) if (W.c[t].was) enroll(t, W.c[t].was);
    }
    // A country that broke away in a civil war is made like the one it comes from, without its planes and ships.
    function enroll(t, was) {
      nations.set(t, { ...nations.get(was), air: undefined, sea: undefined, wars: NONE });
      firsts.set(t, { wing: [0, 0, 0], navy: [0, 0, 0] });
      plainNow.delete(t);
    }
    // Alliances, dependencies and wars that the files of the other countries begin with.
    function settleNations() {
      for (const [t, n] of nations) {
        if (!ownedBy(t).length && baseStates.size) continue;
        if (n.faction) join(t, text(n.faction) || n.faction, t);
        for (const x of n.members || NONE) if (x !== t) { if (!country(t).fac) join(t, T('{0} İttifakı', countryName(t)), t); join(x, country(t).fac); }
        for (const [x, aut] of n.subjects || NONE) if (isTag(x)) setLord(x, aut === 'autonomy_free' ? '' : t, aut);
        for (const x of n.guards || NONE) if (isTag(x)) country(t).v[`guarantee@${x}`] = 1;
      }
      for (const [t, n] of nations) for (const x of n.wars || NONE) if (isTag(x) && ownedBy(t).length) { war(t, x); country(t).agg[x] = 1; }
    }
    function setLord(t, lord, aut = '') {
      const c = country(t), was = c.lord, old = c.aut;
      c.lord = lord; c.aut = lord ? aut : 'autonomy_free'; pacts++; touch(t);
      if (was !== lord || old !== c.aut) delete c.free;
      if (was && !c.gone && (was !== lord || old !== c.aut)) { soon('on_subject_autonomy_level_change', t, was); if (!lord) soon('on_subject_free', t, was); }
      if (was !== lord && warKnown) goHome();
    }

    /* the ground: which states touch, how far they lie apart, which have a coast */
    let ground = null, step = 1, nearAt = [], coastAt = [];  // by the number of a state
    const nearTo = new Map(), overSea = new Map();
    // g: { ids, near: [i, j, i, j, ...], coast, x, y, w, terrain }, all by the place of a state in `ids`
    function setGround(g) {
      ground = g && g.ids && g.near && g.near.length ? { ...g, at: new Map(g.ids.map((id, i) => [id, i])) } : null;
      nearTo.clear(); overSea.clear(); regions = seas = null; pacts++; nearAt = []; coastAt = [];
      if (!ground) return;
      for (const [i, id] of g.ids.entries()) { nearTo.set(id, nearAt[id] = []); coastAt[id] = g.coast[i] ? 1 : 0; }
      const long = [];
      for (let i = 0; i < g.near.length; i += 2) {
        const a = g.ids[g.near[i]], b = g.ids[g.near[i + 1]];
        if ((baseStates.get(a) || NOTHING).no || (baseStates.get(b) || NOTHING).no) continue;
        nearTo.get(a).push(b); nearTo.get(b).push(a);
        long.push(apart(a, b));
      }
      step = Math.max(1e-6, long.sort((a, b) => a - b)[long.length >> 1]);
    }
    function apart(a, b) {
      if (!ground) return 0;
      const i = ground.at.get(a), j = ground.at.get(b);
      if (i === undefined || j === undefined) return 0;
      const dx = Math.abs(ground.x[i] - ground.x[j]);
      return Math.hypot(Math.min(dx, ground.w - dx), ground.y[i] - ground.y[j]);
    }
    const farOff = (a, b) => (ground ? apart(a, b) / step : 1);
    // On the other side of the world: further than Moscow is from Tokyo.
    const abroad = (home, id) => Boolean(ground && home) && apart(home, id) > ground.w * 0.3 && farOff(home, id) > 20;
    const terrainOf = (id) => (ground && ground.terrain && ground.terrain[ground.at.get(id)]) || 'plains';
    const coastal = (id) => coastAt[id] === 1;
    const REACH = 7;  // how far a landing can go, in states
    const seaTo = (id) => {
      let list = overSea.get(id);
      if (!list) {
        const near = nearTo.get(id) || NONE;
        overSea.set(id, list = coastal(id) ? ground.ids.filter(x => x !== id && coastal(x) && farOff(id, x) <= REACH && !near.includes(x)) : NONE);
      }
      return list;
    };
    // Lists by the number of a state; numbers far apart would make a list mostly of holes.
    const rankOf = new Map([...baseStates.keys()].map((id, i) => [id, i])), SPAN = Math.max(0, ...baseStates.keys()) + 1, dense = SPAN <= 16384;
    const numbered = () => (dense ? new Int32Array(SPAN).fill(-1) : []);
    const handed = dense ? new Array(SPAN).fill('') : [];
    // The same with numbers for the countries, for the loops that go over all states of a camp.
    const tagNo = new Map([['', 0]]), handedNo = dense ? new Int32Array(SPAN) : [];
    const noOf = (t) => { let n = tagNo.get(t); if (n === undefined) tagNo.set(t, n = tagNo.size); return n; };
    const give = (id, t) => { handed[id] = t; handedNo[id] = noOf(t); };
    let heldLists = null, holdersAt = -1;
    let swaps = null;  // whose states changed hands since the sides of the wars were looked at; null: too much to tell
    function holder(id) {
      if (holdersAt !== moves) { holdersAt = moves; swaps = null; for (const i of baseStates.keys()) { const s = stateOf(i); give(i, s.con || s.owner); } }
      return handed[id] || '';
    }
    function heldBy(t) {
      if (!heldLists) {
        heldLists = new Map();
        for (const id of baseStates.keys()) { const h = holder(id); if (heldLists.has(h)) heldLists.get(h).push(id); else heldLists.set(h, [id]); }
      }
      return heldLists.get(t) || NONE;
    }
    // Without a map every state of one side lies across some of the other side.
    function neighbours(id) {
      if (ground) return nearAt[id] || NONE;
      const out = [], own = heldBy(holder(id)), i = own.indexOf(id);
      for (const t of country(holder(id)).wars) { const all = heldBy(t); for (let j = 0; j < all.length; j++) if (j % own.length === i % all.length || i % all.length === j % own.length) out.push(all[j]); }
      return out;
    }
    const worthOf = (s) => (s.vp || 0) + 1;
    const chief = (t) => { const c = country(t), home = c.cap && holder(c.cap) === t ? c.cap : 0; if (home) return home; let best = 0, top = -1; for (const id of heldBy(t)) { const w = worthOf(stateOf(id)) + (stateOf(id).owner === t ? 100 : 0); if (w > top) { top = w; best = id; } } return best; };

    /* what a division is worth */
    // Where the files do not say it: a battalion of each kind with the weapons of 1936.
    const USUAL = {
      foot: { sa: 6, ha: 1, de: 22, br: 3, hp: 25, og: 60, mo: 0.3, wd: 2, ap: 4, ar: 0, hd: 0, sp: 4 },
      guns: { sa: 25, ha: 2, de: 10, br: 6, hp: 1, og: 0, mo: 0.1, wd: 3, ap: 5, ar: 0, hd: 0, sp: 4 },
      tank: { sa: 20, ha: 10, de: 6, br: 36, hp: 2, og: 10, mo: 0.3, wd: 2, ap: 40, ar: 30, hd: 0.8, sp: 8 },
      ride: { sa: 6, ha: 1, de: 24, br: 5, hp: 25, og: 60, mo: 0.3, wd: 2, ap: 4, ar: 0, hd: 0.1, sp: 10 },
      help: { sa: 4, ha: 1, de: 4, br: 1, hp: 2, og: 20, mo: 0.3, wd: 0, ap: 1, ar: 0, hd: 0, sp: 99 },
    };
    const VALUES = ['sa', 'ha', 'de', 'br'], FUEL_OF = { tank: 0.6, ride: 0.35 };  // fuel of a battalion in a day
    const kindOfUnit = (id) => (units[id] && units[id].w && units[id].w.aid ? 'help' : /tank|armou?r|panzer/i.test(id) ? 'tank' : /artill|gun|rocket|howitz|anti_(tank|air)/i.test(id) ? 'guns' : /motor|mech|cav|horse/i.test(id) ? 'ride' : 'foot');
    const fightOf = once((id) => {  // what a model of equipment gives, with what it has from those before it
      const list = [];
      for (let e = play.equipment[id], n = 0; e && n < 12; e = play.equipment[e.from || e.of], n++) { list.push(e.w || {}); if (!e.from && !e.of) break; }
      const { of } = gear.get(id) || {};
      if (of && play.equipment[of]) list.push(play.equipment[of].w || {});
      return Object.assign({}, ...list.reverse());
    });
    const modelsOf = once(kind => [...gear.values()].filter(g => (g.of === kind || g.id === kind) && g.made).sort((a, b) => b.year - a.year));
    function newestModel(t, kind) {
      const list = modelsOf(kind), { tech } = country(t), year = W.day / 365;
      for (const g of list) if (t === tag && techs.size ? g.on || labOf(t).eq[g.id] || (givers.get(g.id) || givers.get(g.like) || NONE).some(x => tech[x]) : g.year <= year) return g.id;
      return list.length ? list[list.length - 1].id : kind;
    }
    const mights = new Map();
    let mightYear = 0;
    const bodyOf = (t, name) => {
      const own = country(t).tpl[name];
      if (own) return own;
      const at = lumps[(nations.get(t) || {}).oob], list = at && at.t && at.t[name];
      return list ? { r: tally(list[0]), s: tally(list[1]) } : null;
    };
    const tally = (list) => { const n = {}; for (const k of list) n[k] = (n[k] || 0) + 1; return n; };
    // The kinds a battalion belongs to, as modifiers name them. Where the files give no categories its name has to do.
    const FOOT = 'infantry', isRide = (id, word) => new RegExp(word, 'i').test(id);
    const sortsOf = once((id) => {
      const words = new Set(unitWords(id)), kind = kindOfUnit(id), given = ((units[id] || NOTHING).cat || NONE).length > 0, has = (...list) => list.some(w => words.has(w));
      if (given ? has('category_all_infantry', 'category_light_infantry') || (has('infantry') && !has('category_all_armor')) : kind === 'foot' || kind === 'ride') words.add(FOOT);
      if (given ? has('category_all_armor', 'category_tanks', 'armor') : kind === 'tank') words.add('armor');
      if (given ? has('category_artillery', 'category_line_artillery', 'artillery') : /artill|howitz/i.test(id)) words.add('artillery');
      if (isRide(id, 'rocket')) words.add('rocket');
      if (has('category_cavalry', 'cavalry') || isRide(id, 'cavalry|horse|camel')) words.add('cavalry');
      if (isRide(id, 'motor')) words.add('motorized');
      if (isRide(id, 'mechani[sz]ed')) words.add('mechanized');
      if (given ? has('category_special_forces') : isRide(id, 'marine|mountain|paratroop|ranger')) words.add('special_forces');
      return [...words];
    });
    // Modifiers for some kinds of battalions only, sorted out once for each sum of modifiers: [kind, how much]
    const KIND_MOD = /^(?:modifier_army_sub_unit_(\w+?)|army_(infantry|armor|artillery)|(cavalry|motorized|mechanized|rocket|special_forces))_(attack|defence|max_org)_factor$/;
    const kindMod = once(k => { const x = KIND_MOD.exec(k); return x ? [x[1] || x[2] || x[3], x[4]] : null; }), sortedMods = new WeakMap();
    function kindMods(m) {
      let x = sortedMods.get(m);
      if (!x) {
        x = { attack: [], defence: [], max_org: [] };
        for (const k in m) if (m[k]) { const [kind, what] = kindMod(k) || NONE; if (kind) x[what].push([kind, m[k]]); }
        sortedMods.set(m, x);
      }
      return x;
    }
    const shared = (list, by, i) => { let n = 0; for (const [kind, x] of list) if (by[kind]) n += x * by[kind][i]; return n; };
    function mightOf(t, name) {
      const year = Math.floor(W.day / 365);
      if (year !== mightYear) { mights.clear(); mightYear = year; }
      let ours = mights.get(t);
      if (!ours) mights.set(t, ours = new Map());
      let m = ours.get(name);
      if (m) return m;
      m = { sa: 0, ha: 0, de: 0, br: 0, hp: 0, og: 0, mo: 0, wd: 0, ap: 0, ar: 0, hd: 0, sp: 99, mp: 0, cost: 0, n: 0, aa: 0, fu: 0, on: {}, by: {} };
      let topAr = 0, topAp = 0;
      const body = bodyOf(t, name) || { r: { [NAMELESS]: 10 }, s: {} };
      for (const list of [body.r, body.s]) for (const id in list) {
        const n = list[id], u = units[id] || {}, w = u.w || {}, usual = USUAL[list === body.s ? 'help' : kindOfUnit(id)], sum = { sa: 0, ha: 0, de: 0, br: 0, ap: 0, ar: 0, hd: 0, sp: 0 };
        for (const k in u.need) {
          const model = newestModel(t, k), f = better(t, model, fightOf(model));
          for (const v of VALUES) sum[v] += f[v] || 0;
          sum.ap = Math.max(sum.ap, f.ap || 0); sum.ar = Math.max(sum.ar, f.ar || 0); sum.hd = Math.max(sum.hd, f.hd || 0);
          if (f.sp) sum.sp = sum.sp ? Math.min(sum.sp, f.sp) : f.sp;
          m.cost += u.need[k] * (gear.has(model) && gear.get(model).cost ? priceNow(t, gear.get(model)) : inherited(k, 'cost') || 0) * n;
        }
        const armed = sum.sa || sum.de || sum.br || sum.ha, more = { sa: 0, ha: 0, de: 0, br: 0 };
        for (const [kind, name, x] of country(t).ub || NONE) if (inKind(id, kind)) for (const v of VALUES) if (VALUE_NAMES[v] === name) more[v] += x;
        const fights = m.sa + m.ha, stands = m.de;
        for (const v of VALUES) m[v] += (armed ? sum[v] * Math.max(0, 1 + (w[v] || 0) + more[v]) : usual[v] * Math.max(0, 1 + more[v])) * n;
        for (const kind of sortsOf(id)) { const x = m.by[kind] || (m.by[kind] = [0, 0, 0]); x[0] += m.sa + m.ha - fights; x[1] += m.de - stands; x[2] += n; }
        if (/anti_?air/i.test(id)) m.aa += n;
        m.fu += (FUEL_OF[kindOfUnit(id)] || 0) * (/cav|horse/i.test(id) ? 0 : n);
        const ap = armed ? sum.ap : usual.ap, ar = armed ? sum.ar : usual.ar, sp = w.sp && w.sp > 1 ? w.sp : sum.sp || usual.sp;
        topAp = Math.max(topAp, ap); topAr = Math.max(topAr, ar);
        m.ap += ap * n; m.ar += ar * n; m.hd += (armed ? sum.hd : usual.hd) * n;
        m.hp += (w.hp ?? usual.hp) * n; m.og += (w.og ?? usual.og) * n; m.mo += (w.mo ?? usual.mo) * n; m.wd += (w.wd ?? usual.wd) * n;
        m.mp += (u.mp ?? 1000) * n; m.n += n;
        if (list === body.r) m.sp = Math.min(m.sp, sp);
        for (const g in u.on) { const at = m.on[g] || (m.on[g] = [0, 0]); at[0] += u.on[g][0] * n; at[1] += u.on[g][1] * n; }
      }
      const n = Math.max(1, m.n);
      for (const k of ['ap', 'ar', 'hd', 'og', 'mo']) m[k] /= n;
      for (const g in m.on) { m.on[g][0] /= n; m.on[g][1] /= n; }
      for (const kind in m.by) { const x = m.by[kind]; x[0] /= Math.max(1e-9, m.sa + m.ha); x[1] /= Math.max(1e-9, m.de); x[2] /= n; }
      m.ap = m.ap * 0.6 + topAp * 0.4; m.ar = m.ar * 0.7 + topAr * 0.3;
      m.hp = Math.max(1, m.hp); m.og = Math.max(5, m.og); m.mo = m.mo || 0.3; m.wd = Math.max(1, m.wd); if (m.sp > 90) m.sp = 4;
      m.cost = Math.max(120, m.cost); m.mp = Math.max(1000, m.mp);
      ours.set(name, m);
      return m;
    }

    /* armies: stacks by state, and divisions on their way */
    const sizeOf = (a) => { let n = 0; for (const k in a.d) n += a.d[k]; return n; };
    let posted = null;  // state -> [[tag, stack], ...] of every country that has an army out
    const stirred = new Set();  // the states where that has changed since the day began
    let settled = true;
    const postedAt = (id) => {
      if (!posted) { posted = new Map(); for (const t in W.c) for (const s in W.c[t].arm) enlist(t, Number(s), W.c[t].arm[s]); stirred.clear(); settled = true; }
      else if (!settled) tidyPosted();
      return posted.get(id) || NONE;
    };
    const enlist = (t, id, a) => { const list = posted.get(id); if (list) list.push([t, a]); else posted.set(id, [[t, a]]); };
    const putStack = (t, id, a) => { country(t).arm[id] = a; if (posted) { enlist(t, Number(id), a); stirred.add(Number(id)); } };
    // The same order as after loading, so that a game that is wound back goes the same way again.
    const ranks = new Map();
    const rankOfTag = (t) => { let n = ranks.get(t); if (n === undefined) { ranks.clear(); for (const x in W.c) ranks.set(x, ranks.size); n = ranks.get(t); } return n; };
    function tidyPosted() {
      for (const id of stirred) { const list = posted.get(id); if (list && list.length > 1) list.sort((a, b) => rankOfTag(a[0]) - rankOfTag(b[0])); }
      stirred.clear();
      settled = true;
    }
    function dropStack(t, id) {
      const { arm } = country(t);
      if (posted && arm[id]) { const at = Number(id), rest = (posted.get(at) || NONE).filter(x => x[1] !== arm[id]); if (rest.length) posted.set(at, rest); else posted.delete(at); }
      delete arm[id];
    }
    function post(t, id, d, o, h, g = 0, m = 0) {
      const n = sizeOf({ d }), a = country(t).arm[id];
      if (!n) return;
      if (!a) { putStack(t, id, { d: { ...d }, o, h, g, ...(m ? { m: 1 } : {}) }); return; }
      if (m) a.m = 1;
      const had = sizeOf(a), all = had + n;
      a.o = (a.o * had + o * n) / all; a.h = (a.h * had + h * n) / all; a.g = Math.floor((a.g * had + g * n) / all);
      for (const k in d) a.d[k] = (a.d[k] || 0) + d[k];
    }
    // Takes n divisions out of a stack, of every template its part.
    const isGuest = (t, k) => Boolean((country(t).tpl[k] || NOTHING).by);
    const ownSize = (t, a) => { let n = 0; for (const k in a.d) if (!isGuest(t, k)) n += a.d[k]; return n; };
    function split(t, id, n, own = false) {  // own: volunteers from abroad stay where they are
      const a = country(t).arm[id], out = {};
      if (!a) return out;
      let all = own ? ownSize(t, a) : sizeOf(a), left = Math.min(n, all);
      const kinds = own ? Object.keys(a.d).filter(k => !isGuest(t, k)) : Object.keys(a.d);
      for (const k of kinds) {
        const some = Math.min(a.d[k], all === a.d[k] ? left : Math.round(left * a.d[k] / all));
        all -= a.d[k]; left -= some;
        if (some) out[k] = some;
        if (!(a.d[k] -= some)) delete a.d[k];
      }
      if (left > 0) for (const k of kinds) if (a.d[k]) { const some = Math.min(left, a.d[k]); out[k] = (out[k] || 0) + some; left -= some; if (!(a.d[k] -= some)) delete a.d[k]; }
      if (!Object.keys(a.d).length) dropStack(t, id);
      return out;
    }
    // Divisions that are no more: the number of the played country is kept by template as well.
    function strike(t, d) { if (t === tag) { const { div } = country(tag); for (const k in d) { div[k] = (div[k] || 0) - d[k]; if (div[k] <= 0) delete div[k]; } } }

    const guess = (t) => Math.max(1, Math.round(factoriesOf(t).mil * 1.2 + peopleOf(t) / 8e6 + 1));
    const startArmy = (t) => { const a = lumps[(nations.get(t) || {}).oob]; if (!a || !a.at) return null; let n = 0; for (const id in a.at) n += sizeOf({ d: a.at[id] }); return n; };
    const peopleOf = (t) => { let n = 0; for (const id of ownedBy(t)) if (holder(id) === t) { const s = stateOf(id); n += (s.mp || 0) * willing(s, t); } return n * grown(t); };
    // Divisions of any country. In peace an army that nobody has called up grows with the factories.
    function divisionsOf(t) {
      const c = country(t);
      if (t === tag) return divisions(c);
      if (c.on) { let n = 0; for (const id in c.arm) n += sizeOf(c.arm[id]); for (const m of c.mov) n += sizeOf(m); return n; }
      const first = startArmy(t) ?? guess(t);
      return first + newDivisions(t, first);
    }
    const MIL_SHARE = 0.5;  // of what the arms factories make goes to new divisions, the rest keeps up what is there, and builds planes
    const unitCost = (t) => mightOf(t, usualTemplate(t)).cost;
    const newDivisions = (t, first) => Math.max(0, Math.min(Math.floor((W.day - W.start) * factoriesOf(t).mil * LINE_SPEED.mil * MIL_SHARE * 0.5 / unitCost(t)), first * 2 + 6, Math.floor(peopleOf(t) * 0.03 / 12000)));
    function usualTemplate(t) {
      const c = country(t);
      let best = NAMELESS, top = 0;
      const most = (d) => { for (const k in d) if (d[k] > top && !(c.tpl[k] || NOTHING).by) { top = d[k]; best = k; } };
      if (t === tag) most(c.div);
      else {
        const all = {}, a = lumps[(nations.get(t) || {}).oob];
        for (const box of [c.on ? c.arm : (a && a.at) || {}]) for (const id in box) { const d = box[id].d || box[id]; for (const k in d) all[k] = (all[k] || 0) + d[k]; }
        most(all);
      }
      return best;
    }
    // Calls the army of a country up: from then on it stands on the map.
    function raise(t) {
      const c = country(t);
      if (t === tag) { muster(); return; }
      if (c.on || !heldBy(t).length) return;
      const a = lumps[(nations.get(t) || {}).oob], first = startArmy(t), more = first === null ? 0 : newDivisions(t, first), name = usualTemplate(t), home = chief(t);
      if (first !== null) for (const id in a.at) post(t, holder(Number(id)) === t ? Number(id) : home, a.at[id], 1, 1, 10);
      const rest = first === null ? divisionsOf(t) : more;
      c.on = Math.max(1, W.day);
      if (docs.size && !c.taught) {  // what its forces have learned in peace, once
        const years = Math.max(0, W.day / 365 - 1.5);
        c.taught = 1;
        for (let k = 0; k < 3; k++) { c.xp[k] = Math.min(500, round2(c.xp[k] + 25 + 45 * Math.min(6, years))); for (let n = 0; n < 5; n++) planDoctrines(t); }
      }
      if (rest) post(t, home, { [name]: rest }, 1, 1, 0);
      c.pot = 0;
    }
    // The divisions of the played country are counted by template; here every one of them gets a place.
    let checked = -1;
    function muster() {
      const c = country(tag);
      if (!warKnown) return;
      const have = {};
      for (const id in c.arm) {
        if (holder(Number(id)) !== tag && (!allied(tag, holder(Number(id))) || atWar(tag, holder(Number(id))))) { const { d, o, h } = c.arm[id], home = chief(tag); dropStack(tag, id); if (home) post(tag, home, d, o, h); }
      }
      for (const box of [...Object.values(c.arm), ...c.mov]) for (const k in box.d) have[k] = (have[k] || 0) + box.d[k];
      for (const k in { ...have, ...c.div }) {
        let gap = (c.div[k] || 0) - (have[k] || 0);
        if (gap > 0) { const home = chief(tag); if (home) post(tag, home, { [k]: gap }, W.running && c.wars.length ? 0.5 : 1, 1); }
        for (const box of gap < 0 ? [...Object.values(c.arm), ...c.mov] : NONE) { const some = Math.min(-gap, box.d[k] || 0); if (!some) continue; gap += some; if (!(box.d[k] -= some)) delete box.d[k]; }
      }
      for (const id in c.arm) if (!sizeOf(c.arm[id])) dropStack(tag, id);
      c.mov = c.mov.filter(sizeOf);
      checked = W.day;
    }

    /* who fights beside whom */
    const allied = (a, b) => { if (!a || !b) return false; const x = country(a), y = country(b); return Boolean((x.fac && x.fac === y.fac) || x.lord === b || y.lord === a || (x.lord && x.lord === y.lord)); };
    const friends = (a, b) => a === b || (allied(a, b) && !atWar(a, b) && country(a).wars.some(w => country(b).wars.includes(w)));
    // Who fights beside whom, and against whom: that changes with the pacts only. Allies share one camp, and with it one picture of the front.
    const camps = new Map();
    let sideMoves = -1, sidePacts = -1, still = false;  // still: states change hands one after another, look when they are done
    function campOf(t) {
      let camp = camps.get(t);
      if (!camp) {
        const foes = [...country(t).wars].sort(), all = [t, ...Object.keys(W.c).filter(x => x !== t && !W.c[x].out && W.c[x].wars.length && friends(t, x))].sort(), key = `${all}|${foes}`;
        camp = camps.get(key) || { all, foes, side: null, day: -1, wetDay: -1, air: 0, sea: 0, sky: null, wet: null, aims: null, rivals: null };
        camps.set(t, camp).set(key, camp);
      }
      return camp;
    }
    // Everything that depends only on who holds what and who fights whom: worked out once until that changes.
    function sideOf(t) {
      if (sidePacts !== pacts) { camps.clear(); sidePacts = pacts; sideMoves = moves; swaps = new Set(); }
      else if (sideMoves !== moves && !still) {
        const far = (camp) => swaps && !camp.all.some(x => swaps.has(x)) && !camp.foes.some(x => swaps.has(x));
        for (const camp of camps.values()) if (camp.side && !far(camp)) camp.side = null;
        sideMoves = moves; swaps = new Set();
      }
      const camp = campOf(t);
      return camp.side || (camp.side = lookAt(camp));
    }
    function lookAt(camp) {
      const foes = new Set(camp.foes.filter(w => heldBy(w).length)), side2 = camp.all.filter(x => heldBy(x).length);
      const s = { foes, with: new Set(side2), front: [], root: numbered(), fed: new Set(), far: new Set(), camp, shores: null, over: null, get coast() { return shoresOf(this).coast; } }, { root } = s, land = [];
      const top = (i) => { let r = i; while (root[r] !== r) r = root[r]; while (root[i] !== r) { const next = root[i]; root[i] = r; i = next; } return r; };
      for (const x of side2) for (const id of heldBy(x)) { land.push(id); root[id] = ground ? id : 0; }
      if (ground) {
        const enemy = [];
        for (const x of foes) enemy[noOf(x)] = 1;
        for (let i = 0; i < land.length; i++) {
          const id = land[i], near = nearAt[id] || NONE;
          let hot = null;
          for (let j = 0; j < near.length; j++) {
            const n = near[j];
            if (root[n] >= 0) { if (n < id) { const a = top(n), b = top(id); if (a !== b) root[a] = b; } }
            else if (enemy[handedNo[n]] === 1) (hot || (hot = [])).push(n);
          }
          if (hot) s.front.push({ id, foes: hot });
        }
      } else {
        root[0] = 0;
        for (const id of land) { const hot = neighbours(id).filter(n => foes.has(holder(n))); if (hot.length) s.front.push({ id, foes: hot }); }
      }
      for (const id of land) root[id] = top(id);
      // Supply comes from the capitals, and from port to port.
      const ports = new Map();
      for (const x of side2) { const home = chief(x); if (home) s.fed.add(root[home]); }
      if (ground) for (const id of land) if (coastal(id)) { const st = stateOf(id); if (st.b.naval_base || st.b.dockyard || worthOf(st) > 9) ports.set(root[id], id); }
      s.ports = ports;
      if ([...ports.keys()].some(r => s.fed.has(r))) for (const r of ports.keys()) if (!s.fed.has(r)) s.far.add(r);  // fed by convoys
      for (const r of s.far) s.fed.add(r);
      s.hot = new Map(s.front.map(f => [f.id, f])); s.land = land;
      return s;
    }
    // The coasts opposite the enemy, all of them and by country. Looked for only when somebody asks.
    function shoresOf(side) {
      if (side.shores) return side.shores;
      const by = new Map(), coast = [], { foes } = side, enemy = [], facing = (x) => enemy[handedNo[x]] === 1;
      for (const x of foes) enemy[noOf(x)] = 1;
      if (ground && foes.size) for (const id of side.land) if (coastal(id) && seaTo(id).some(facing)) { coast.push(id); const t = holder(id); (by.get(t) || by.set(t, []).get(t)).push(id); }
      return (side.shores = { by, coast });
    }
    // The first enemy that can be reached over the sea
    function overSeas(side) {
      if (side.over === null) side.over = [...side.foes].find(f => side.coast.some(id => seaTo(id).some(x => holder(x) === f))) || '';
      return side.over;
    }
    const madePort = (b) => { if (b === 'naval_base' || b === 'dockyard') pacts++; };  // a port opens a way for supplies

    /* the sky, the sea and fuel

       Planes fly over regions and ships sail on seas: groups of neighbouring states around an important town. Every sixth
       day a country at war sees what there is to do and where, and shares its planes and ships out. Only the shares are
       kept, so losses and new planes change nothing about them. Over a region and on a sea the two sides are compared,
       each with what it has sent there. */
    const EMPTY = [0, 0, 0], round2 = (n) => Math.round(n * 100) / 100;
    let regions = null, seas = null;  // { of: the number of a state's region, heads: [state, ...] }
    function gather(list, wide) {  // around the towns that count most, and none of these near another
      const { at, x, y, w } = ground, far = (wide * step) ** 2, heads = [], hx = [], hy = [], of = [], worth = (id) => (baseStates.get(id) || {}).vp || 0;
      const nearest = (i) => {
        let best = -1, top = Infinity;
        for (let h = 0; h < heads.length; h++) { let dx = Math.abs(x[i] - hx[h]); dx = Math.min(dx, w - dx); const dy = y[i] - hy[h], d = dx * dx + dy * dy; if (d < top) { top = d; best = h; } }
        return top <= far ? best : -1;
      };
      for (const id of [...list].sort((a, b) => worth(b) - worth(a) || a - b)) { const i = at.get(id); if (nearest(i) < 0) { heads.push(id); hx.push(x[i]); hy.push(y[i]); } }
      for (const id of list) of[id] = nearest(at.get(id));
      return { of, heads };
    }
    const airMap = () => regions || (regions = ground ? gather(ground.ids, 6) : { of: [], heads: [0] });
    // The ready-made map has the real seas, as points: { name, x, y, x, y, ... } in parts of its width.
    function realSeas(list) {
      const { at, x, y, w } = ground, of = [], heads = [], names = [], place = new Map(), worth = (id) => (baseStates.get(id) || {}).vp || 0;
      for (const id of list) {
        const i = at.get(id);
        let best = null, top = Infinity;
        for (const s of ground.seas) for (let k = 1; k < s.length; k += 2) { let dx = Math.abs(x[i] - s[k] * w); dx = Math.min(dx, w - dx); const dy = y[i] - s[k + 1] * w, d = dx * dx + dy * dy; if (d < top) { top = d; best = s; } }
        if (!place.has(best)) { place.set(best, heads.length); heads.push(id); names.push(best[0]); }
        const z = of[id] = place.get(best);
        if (worth(id) > worth(heads[z])) heads[z] = id;
      }
      return { of, heads, names };
    }
    const seaMap = () => seas || (seas = !ground ? { of: [], heads: [0] } : ground.seas && ground.seas.length ? realSeas(ground.ids.filter(coastal)) : gather(ground.ids.filter(coastal), 9));
    const regionOf = (id) => airMap().of[id] || 0;
    const seaOf = (id) => seaMap().of[id] || 0;
    const regionName = (z) => (ground ? T('{0} çevresi', plain(stateName(airMap().heads[z]))) : T('Bütün cephe'));
    const seaName = (z) => (seaMap().names ? seaMap().names[z] : ground ? T('{0} açıkları', plain(stateName(seaMap().heads[z]))) : T('Bütün denizler'));

    // Planes: 1 fighters, 2 close support, 3 bombers. Ships: 1 big, 2 escorts, 3 submarines, 4 convoys.
    const isPlane = once((id) => { for (let e = play.equipment[id], n = 0; e && n < 12; e = play.equipment[e.from || e.of], n++) if (e.kind) return /air|fighter|bomber|plane|cas\b/i.test(e.kind) && !/anti|artill/i.test(e.kind); return false; });
    const sortOf = (id) => `${(gear.get(id) || {}).of || ''} ${id}`;
    const planeSort = once(id => (/transport|scout|recon/i.test(id) ? -1 : /(^|[_ ])cas([_ ]|$)|close_support|ground_attack/i.test(sortOf(id)) ? 2 : /fighter|interceptor|small_plane_airframe/i.test(sortOf(id)) ? 1 : 3));
    const shipSort = once(id => (/convoy|transport|landing_craft/i.test(sortOf(id)) ? 4 : /submarine/i.test(sortOf(id)) ? 3 : /destroyer|light_cruiser|hull_light|hull_cruiser|screen|torpedo|frigate|corvette/i.test(sortOf(id)) ? 2 : 1));
    const SHIP_WORTH = { battleship: 8, battlecruiser: 7, battle_cruiser: 7, carrier: 9, heavy_cruiser: 4, light_cruiser: 3, destroyer: 1, submarine: 1 };
    const PLANE_SPLIT = [0.5, 0.25, 0.25], SHIP_SPLIT = [0.4, 0.4, 0.2], PLANES_MADE = 0.06, SHIPS_MADE = 0.0025;  // what a factory of a country without lines adds in a day
    // The planes and ships of a file as numbers. `kept` may take some of them away.
    function splitPlanes(list, kept = no) {
      if (typeof list === 'number') return PLANE_SPLIT.map(k => k * list);
      const sum = [0, 0, 0];
      for (const id in list) { const k = planeSort(id); if (k > 0 && !kept(id, list[id])) sum[k - 1] += list[id]; }
      return sum;
    }
    function splitShips(list, kept = no) {
      if (typeof list === 'number') return SHIP_SPLIT.map(k => k * list);
      const sum = [0, 0, 0];
      for (const key in list) { const [kind] = key.split(' '), k = shipSort(kind); if (k < 4 && !kept(key, list[key])) sum[k - 1] += list[key] * (SHIP_WORTH[kind] || 2); }
      return sum;
    }
    // "destroyer destroyer_1": the model, or the oldest one of its kind.
    const oldShip = (key) => { const [kind, model] = key.split(' '); if (gear.has(model) && gear.get(model).made) return model; const list = modelsOf(kind); return list.length ? list[list.length - 1].id : ''; };
    const shipWorth = (g) => Math.min(9, g.cost / 1000);
    const firsts = new Map();  // the planes and ships that a country starts with
    function firstOf(t) {
      let f = firsts.get(t);
      if (!f) { const n = nations.get(t) || {}; firsts.set(t, f = { wing: splitPlanes((lumps[n.air] || {}).planes || (lumps[n.oob] || {}).planes), navy: splitShips((lumps[n.sea] || {}).ships || (lumps[n.oob] || {}).ships) }); }
      return f;
    }
    let counted = null, countedDay = -1;  // the planes and ships of the played country, once a day
    function ownForces() {
      if (counted && countedDay === W.day) return counted;
      const c = country(tag), wing = [...(c.wing || (lumped() ? madeWing(tag) : EMPTY))], navy = [...(c.navy || (lumped() ? madeNavy(tag) : EMPTY))];
      let year = 0, n = 0, boats = Math.max(0, c.boats);
      for (const id in c.stock) {
        const g = gearOf(id), k = c.stock[id];
        if (!g || k <= 0) continue;
        if (g.kind === 'nav') { const s = shipSort(g.base || id); if (s === 4) boats += k; else navy[s - 1] += k * shipWorth(g); }
        else if (isPlane(g.base || id)) { const s = planeSort(g.base || id); if (s > 0) { wing[s - 1] += k; year += (g.year || 1936) * k; n += k; } }
      }
      countedDay = W.day;
      return (counted = { wing, navy, boats, year: n ? year / n : W.day / 365 - 2 });
    }
    const fewer = () => { counted = null; };
    // What the factories have made since the start, for whoever has no production lines.
    const madeWing = (t) => { const made = factoriesOf(t).mil * (W.day - W.start) * PLANES_MADE; return firstOf(t).wing.map((n, i) => n + made * PLANE_SPLIT[i]); };
    const madeNavy = (t) => { const made = factoriesOf(t).nav * (0.5 + (W.day - W.start) * SHIPS_MADE); return firstOf(t).navy.map((n, i) => n + made * SHIP_SPLIT[i]); };
    const wingOf = (t) => (t === tag ? ownForces().wing : country(t).wing || madeWing(t));
    const navyOf = (t) => (t === tag ? ownForces().navy : country(t).navy || madeNavy(t));
    const total = (list) => list[0] + list[1] + list[2];
    const SHIP_SIZE = [6, 1.35, 1];  // what a ship is worth on average: big ones six
    const shipsOf = (t) => navyOf(t).map((n, k) => n / SHIP_SIZE[k]);
    // Takes planes or ships away: the oldest first. `n` in planes, or in what ships are worth.
    function losePlanes(t, k, n) {
      const c = country(t);
      if (!(n > 0)) return 0;
      c.toll[0] = round2(c.toll[0] + n);
      if (t !== tag || lumped()) { if (!c.wing) c.wing = wingOf(t).map(round2); c.wing[k] = Math.max(0, round2(c.wing[k] - n)); if (t === tag) fewer(); return n; }
      const own = c.wing ? Math.min(c.wing[k], n) : 0;
      if (own) c.wing[k] = round2(c.wing[k] - own);
      let left = Math.floor(n - own + luck());
      for (const id of Object.keys(c.stock).filter(x => { const g = gearOf(x); return g && isPlane(g.base || x) && planeSort(g.base || x) === k + 1; }).sort((a, b) => (gearOf(a).year || 0) - (gearOf(b).year || 0))) {
        if (left <= 0) break;
        left -= takeStock(c, id, Math.min(left, c.stock[id]));
      }
      fewer();
      return n;
    }
    function loseShips(t, k, n) {
      const c = country(t);
      if (!(n > 0)) return [];
      if (t !== tag || lumped()) { if (!c.navy) c.navy = navyOf(t).map(round2); c.navy[k] = Math.max(0, round2(c.navy[k] - n)); c.toll[2] = round2(c.toll[2] + n / SHIP_SIZE[k]); if (t === tag) fewer(); return []; }
      const own = c.navy ? Math.min(c.navy[k], n) : 0, gone = [];
      if (own) c.navy[k] = round2(c.navy[k] - own);
      let left = n - own;
      for (const id of Object.keys(c.stock).filter(x => { const g = gearOf(x); return g && g.kind === 'nav' && shipSort(g.base || x) === k + 1; }).sort((a, b) => (gearOf(a).year || 0) - (gearOf(b).year || 0))) {
        const worth = shipWorth(gearOf(id));
        // A part of a ship is a chance to lose it.
        while (left > 0 && c.stock[id] > 0) { if (left < worth && luck() > left / worth) { left = 0; break; } takeStock(c, id, 1); gone.push(id); left -= worth; }
        if (left <= 0) break;
      }
      c.toll[2] = round2(c.toll[2] + own / SHIP_SIZE[k] + gone.length);
      fewer();
      return gone;
    }

    /* fuel: from oil and refineries, for tanks, planes and ships */
    const fuelKnown = resourceNames.includes('oil');
    const builtBy = (t, b) => { let n = 0; for (const id of heldBy(t)) n += stateOf(id).b[b] || 0; return n; };
    const ofStates = (t, key) => { let n = 0; for (const id of heldBy(t)) n += stateMods(stateOf(id))[key] || 0; return n; };
    const fuelRoom = (t) => Math.round((1000 + mod(t, 'max_fuel') + 10 * factoriesOf(t).all + 600 * builtBy(t, 'fuel_silo') + (loud ? ofStates(t, 'max_fuel_building') : 0)) * Math.max(0.1, 1 + mod(t, 'max_fuel_factor')));
    function fuelMade(t) {
      let oil;
      if (t === tag) { oil = supplies().oil || 0; for (const w of lineWork()) oil -= (w.g.res.oil || 0) * w.n; }
      else oil = (resourcesOf(t).oil || 0) + Math.min(16, factoriesOf(t).civ * 0.2) * PER_TRADE * 0.5;  // the others buy what they lack
      return Math.max(0, mod(t, 'fuel_gain') + (loud ? ofStates(t, 'fuel_gain_from_states') * (1 + mod(t, 'fuel_gain_factor_from_states')) : 0) - mod(t, 'fuel_cost') + (12 + mod(t, 'base_fuel_gain')) * (1 + mod(t, 'base_fuel_gain_factor')) + (Math.max(0, oil) * 1.5 * Math.max(0, 1 + mod(t, 'production_oil_factor')) + builtBy(t, 'synthetic_refinery') * 15) * (1 + mod(t, 'fuel_gain_factor')));
    }
    function fuelUsed(t) {
      const c = country(t), m = modifiersOf(t);
      let army = 0, air = 0, sea = 0;
      if (c.wars.length) {
        const side = sideOf(t), w = wingOf(t), n = navyOf(t);
        for (const id in c.arm) { const a = c.arm[id], hot = side.hot.has(Number(id)) ? 1 : 0.35; for (const k in a.d) army += mightOf(t, k).fu * a.d[k] * hot; }
        for (const z in c.fly) for (let k = 0; k < 3; k++) air += c.fly[z][k] * w[k];
        for (const z in c.sea) sea += c.sea[z][0] * (n[0] + n[1]) + c.sea[z][1] * n[2] * 0.5;
      }
      const [x, y, z] = c.drill;
      return { army: army * Math.max(0, 1 + (m.army_fuel_consumption_factor || 0)) + x * DRILL_FUEL, sea: sea * 0.08 * Math.max(0, 1 + (m.navy_fuel_consumption_factor || 0)) + y * DRILL_FUEL, air: air * 0.012 * Math.max(0, 1 + (m.air_fuel_consumption_factor || 0)) + z * DRILL_FUEL };
    }
    const DRILL_FUEL = 8, DRILL_GAIN = 0.15;
    function tank(t, full = 1) {  // the store; a country that has not needed one yet has it full
      const c = country(t);
      if (!c.fu) { const room = fuelRoom(t); c.fu = [Math.round(room * full), 0, 0, room]; }
      return c.fu;
    }
    function fuelDay(t, c, look) {
      if (!fuelKnown) return;
      const fu = tank(t);
      if (look) { const use = fuelUsed(t); fu[1] = round2(fuelMade(t)); fu[2] = round2(use.army + use.sea + use.air); fu[3] = fuelRoom(t); }
      fu[0] = round2(clamp(fu[0] + fu[1] - fu[2], 0, fu[3]));
    }
    // 0: there is enough. 1: nothing runs any more.
    const dryness = (c) => (!fuelKnown || !c.fu || c.fu[0] > 0 || c.fu[2] <= c.fu[1] ? 0 : 1 - c.fu[1] / c.fu[2]);

    // What a camp has over each region today: fighters, help for the troops, bombers; and on each sea: battle, escort, submarines.
    function skyOf(side) {
      const { camp } = side;
      if (camp.day === W.day) return camp.sky;
      camp.day = W.day; camp.air = 0; camp.sky = new Map();
      for (const x of side.with) {
        const c = country(x), w = wingOf(x);
        camp.air += total(w);
        if (!total(w)) continue;
        const m = modifiersOf(x), fit = quality(x === tag ? ownForces().year : W.day / 365 - 2) * (1 - 0.8 * dryness(c)) * plus(m.air_mission_efficiency), all = m.air_attack_factor;
        const flown = (m.air_agility_factor || 0) * 0.4 + (m.air_maximum_speed_factor || 0) * 0.4 + (m.air_night_penalty || 0) * -0.3 + (m.air_weather_penalty || 0) * -0.2 + (m.air_nav_efficiency || 0) * 0.2;
        const up = w[0] * fit * plus(all, m.air_superiority_efficiency, m.air_superiority_detect_factor, (m.air_detection || 0) * 0.5, (m.air_ace_generation_chance_factor || 0) * 0.05, flown), help = fit * plus(all, m.air_cas_efficiency, flown), far = w[2] * fit * plus(m.air_strategic_bomber_bombing_factor, (m.air_bombing_targetting || 0) * 0.5, flown);
        for (const z in c.fly) {
          const p = c.fly[z], s = camp.sky.get(+z) || camp.sky.set(+z, [0, 0, 0]).get(+z);
          s[0] += up * p[0];
          s[1] += (w[1] * p[1] + (c.raid ? 0 : w[2] * p[2] * 0.5)) * help;
          if (c.raid) s[2] += far * p[2];
        }
      }
      return camp.sky;
    }
    // What guns, speed, order and the planes on board add to a fleet.
    const SAILED = [['naval_heavy_gun_hit_chance_factor', 0.3], ['naval_light_gun_hit_chance_factor', 0.2], ['naval_torpedo_hit_chance_factor', 0.2], ['naval_critical_score_chance_factor', 0.2], ['naval_speed_factor', 0.3], ['positioning', 0.3], ['screening_efficiency', 0.3], ['naval_morale_factor', 0.2], ['navy_org_factor', 0.3],
      ['naval_night_attack', 0.3], ['naval_strike_attack_factor', 0.15], ['naval_strike_targetting_factor', 0.15], ['naval_strike_agility_factor', 0.05], ['naval_strike', 0.15], ['navy_carrier_air_attack_factor', 0.15], ['navy_carrier_air_targetting_factor', 0.1], ['navy_carrier_air_agility_factor', 0.05], ['sortie_efficiency', 0.15], ['fighter_sortie_efficiency', 0.05], ['navy_weather_penalty', -0.2], ['naval_enemy_fleet_size_ratio_penalty_factor', 0.1]];
    const sailed = (m) => { let n = 0; for (const [k, w] of SAILED) if (m[k]) n += m[k] * w; return n; };
    function waterOf(side) {
      const { camp } = side;
      if (camp.wetDay === W.day) return camp.wet;
      camp.wetDay = W.day; camp.sea = 0; camp.wet = new Map();
      for (const x of side.with) {
        const c = country(x), n = navyOf(x);
        camp.sea += total(n);
        if (!total(n)) continue;
        const m = modifiersOf(x), wet = (1 - 0.7 * dryness(c)) * admiral(x), line = (n[0] * plus(m.navy_capital_ship_attack_factor) + n[1] * 0.7 * plus(m.navy_screen_attack_factor)) * wet * plus((m.naval_coordination || 0) * 0.5, m.naval_damage_factor, m.naval_hit_chance, sailed(m));
        const escort = n[1] * wet * plus(m.convoy_escort_efficiency, (m.navy_submarine_detection_factor || 0) * 0.5), under = n[2] * wet * plus(m.navy_submarine_attack_factor, m.convoy_raiding_efficiency_factor, (m.naval_torpedo_hit_chance_factor || 0) * 0.5, (m.naval_torpedo_cooldown_factor || 0) * -0.3);
        for (const z in c.sea) {
          const p = c.sea[z], s = camp.wet.get(+z) || camp.wet.set(+z, [0, 0, 0]).get(+z);
          s[0] += line * p[0]; s[1] += escort * p[0]; s[2] += under * p[1];
        }
      }
      return camp.wet;
    }
    const plus = (...list) => Math.max(0, list.reduce((n, x) => n + (x || 0), 1));  // 1 and the modifiers, never below nothing
    const rate = (x, y, few) => (x - y) / (x + y + few);  // from -1, the others have it all, to 1
    const CLEAR = { up: 0, mine: 0, theirs: 0 };
    function airOver(a, b, id) {
      const z = regionOf(id), x = skyOf(sideOf(a)).get(z) || EMPTY, y = skyOf(sideOf(b)).get(z) || EMPTY;
      return x === EMPTY && y === EMPTY ? CLEAR : { up: rate(x[0], y[0], 20), mine: x[1], theirs: y[1] };
    }
    const weighed = (t, what) => { const s = sideOf(t); (what === 'sea' ? waterOf : skyOf)(s); return s.camp[what]; };
    const edge = (a, b, what) => { const x = weighed(a, what), y = weighed(b, what); return x + y > 0 ? (x - y) / (x + y) : 0; };
    // Who rules the water at a coast. Where nobody has sent ships, the whole fleets count.
    function seaEdge(a, b, id) {
      const z = seaOf(id), x = waterOf(sideOf(a)).get(z) || EMPTY, y = waterOf(sideOf(b)).get(z) || EMPTY;
      return x[0] + y[0] > 0.5 ? clamp(rate(x[0], y[0], 3) + 0.15 * airOver(a, b, id).up, -1, 1) : edge(a, b, 'sea');
    }
    let crowd = null;  // the battles as they were when the day began: how many in a region, and in which regions a country attacks
    function busyAt() {
      if (crowd) return crowd;
      crowd = { at: new Map(), by: new Map() };
      for (const x in W.bat) {
        const z = regionOf(Number(x));
        crowd.at.set(z, (crowd.at.get(z) || 0) + 1);
        for (const t of new Set(Object.keys(W.bat[x].from).map(k => k.split('@')[0]))) (crowd.by.get(t) || crowd.by.set(t, []).get(t)).push(z);
      }
      return crowd;
    }
    const crowdAt = (id) => Math.max(1, busyAt().at.get(regionOf(id)) || 0);
    // How much planes add to the blows of the troops. guns: anti-air battalions in a division of the others.
    const fromAbove = (n, up, guns, id) => { if (!n) return 0; const x = n / crowdAt(id) * (0.6 + 0.4 * up) * (1 - Math.min(0.6, guns * 0.3)); return 0.35 * x / (x + 60); };

    // The most important places of a list, as shares that make 1.
    function spread(want, most) {
      let sum = 0;
      const all = [...want].filter(x => x[1] > 0).sort((a, b) => b[1] - a[1] || a[0] - b[0]).slice(0, most);
      for (const x of all) sum += x[1];
      return all.map(([z, w]) => [z, Math.round(w / sum * 1000) / 1000]);
    }
    let harbourMoves = -1, plantMoves = -1, plantWorks = -1;
    const harbourOf = new Map(), plantOf = new Map();
    const tallyBy = (t, what) => { const sum = new Map(); for (const id of heldBy(t)) what(stateOf(id), id, (z, n) => sum.set(z, (sum.get(z) || 0) + n)); return sum; };
    // The coasts and the factories that a country holds: sea or region -> how much.
    function harbours(t) {
      if (harbourMoves !== moves) { harbourMoves = moves; harbourOf.clear(); }
      let h = harbourOf.get(t);
      if (!h) { harbourOf.set(t, h = tallyBy(t, (s, id, add) => { if (coastal(id)) add(seaOf(id), 3 + Math.round(s.vp || 0)); })); h.all = 0; for (const n of h.values()) h.all += n; }
      return h;
    }
    function plants(t) {  // factories by region, and the guns that protect them
      if (plantMoves !== moves || plantWorks !== works) { plantMoves = moves; plantWorks = works; plantOf.clear(); }
      let h = plantOf.get(t), guns = 0;
      if (!h) { plantOf.set(t, h = tallyBy(t, (s, id, add) => { const n = (s.b.arms_factory || 0) + (s.b.industrial_complex || 0) + (s.b.dockyard || 0); if (n) add(regionOf(id), n); guns += s.b.anti_air_building || 0; })); h.guns = guns; }
      return h;
    }
    const RANGE = 14;  // how far bombers fly, in states
    // Where bombers find factories: region -> how much it is worth and who has the most there.
    function aimsOf(side) {
      const { camp } = side;
      let far = -0.7;
      for (const x of side.with) far = Math.max(far, mod(x, 'air_range_factor'));
      const reach = RANGE * Math.max(0.3, 1 + far);
      if (camp.aims && camp.aims.moves === moves && camp.aims.works === works && camp.aims.reach === reach) return camp.aims;
      const all = camp.aims = Object.assign(new Map(), { moves, works, reach }), bases = [...side.with].map(chief).filter(Boolean), { heads } = airMap();
      for (const f of side.foes) for (const [z, n] of plants(f)) { const x = all.get(z) || all.set(z, { w: 0, n: 0, t: '' }).get(z); x.w += n; if (n > x.n) { x.n = n; x.t = f; } }
      if (ground) for (const [z, x] of all) { let d = Infinity; for (const id of bases) d = Math.min(d, farOff(id, heads[z])); if (d > reach) all.delete(z); else x.w /= 3 + d; }
      return all;
    }
    function flyOut(t, c, side) {
      const own = t === tag && !W.ai ? c.wish : NOTHING, want = new Map(), add = (z, w) => want.set(z, (want.get(z) || 0) + w), home = chief(t);
      let front = 0;
      const faced = (f) => f.foes.some(x => postedAt(x).some(([y]) => side.foes.has(y)));  // an empty border, such as one between colonies, needs next to nothing
      for (const f of side.front) if (c.arm[f.id] || holder(f.id) === t) { front++; add(regionOf(f.id), W.bat[f.id] ? 5 : faced(f) ? 1 : 0.1); }
      for (const z of busyAt().by.get(t) || NONE) add(z, 4);
      if (!front) {
        for (const id of shoresOf(side).by.get(t) || NONE) { add(regionOf(id), 5); for (const x of seaTo(id)) if (side.foes.has(holder(x))) add(regionOf(x), 2); }
        if (!want.size) for (const f of side.front) add(regionOf(f.id), 0.5);  // nothing of its own: it helps its friends
      }
      let sum = 0;
      for (const w of want.values()) sum += w;
      const troops = spread(own.air ? Object.entries(own.air).map(([z, w]) => [Number(z), w]) : want, 8);
      if (home) add(regionOf(home), sum * 0.15 + 0.5);
      const guard = own.air ? troops : spread(want, 9);
      // Bombers go for factories where there is no front to help.
      c.raid = own.raid ? (own.raid === 'raid' ? 1 : 0) : front ? 0 : 1;
      let far = troops;
      if (c.raid) {
        const goals = new Map();
        for (const [z, x] of aimsOf(side)) goals.set(z, x.w);
        far = spread(goals, 2);
      }
      c.fly = {};
      const put = (list, k) => { for (const [z, w] of list) (c.fly[z] || (c.fly[z] = [0, 0, 0]))[k] = w; };
      put(guard, 0); put(troops, 1); put(far, 2);
    }
    // Six days in the air: fighters meet, bombers find their targets, guns on the ground fire.
    function airWar(t, c, side) {
      const w = wingOf(t), lost = [0, 0, 0], guards = Math.max(0.5, 1 + mod(t, 'air_defence_factor')), firm = Math.max(0.5, 1 + mod(t, 'air_strategic_bomber_defence_factor') + mod(t, 'air_escort_efficiency') * 0.5 - mod(t, 'strategic_bomb_visibility') * 0.3), mishap = 0.008 * Math.max(0, 1 + mod(t, 'air_accidents_factor') + mod(t, 'air_accidents')), sky = skyOf(side), { camp } = side, against = camp.rivals || (camp.rivals = [...new Set(camp.foes.map(campOf))].map(x => x.all[0]));
      let sum = 0;
      for (const key in c.fly) {
        const p = c.fly[key], z = Number(key), ours = (sky.get(z) || EMPTY)[0];
        let foes = 0;
        for (const s of against) foes += (skyOf(sideOf(s)).get(z) || EMPTY)[0];
        const risk = foes / (foes + ours + 20), aim = c.raid && p[2] && w[2] ? aimsOf(side).get(z) : null;
        const heat = busyAt().at.has(z) || aim ? 1 : 0.25;  // where nobody fights on the ground there is little to fly for
        lost[0] += w[0] * p[0] * 0.05 * risk * heat;
        lost[1] += w[1] * p[1] * (0.07 * risk + mishap) * heat;
        lost[2] += w[2] * p[2] * (0.07 * risk / firm + mishap) * heat;
        sum += foes * risk;
        if (!aim) continue;
        const x = country(aim.t), shield = 1 - clamp(plants(aim.t).guns * 0.02 * Math.max(0, 1 + mod(aim.t, 'static_anti_air_damage_factor') + mod(aim.t, 'static_anti_air_hit_chance_factor')) + (mod(aim.t, 'air_intercept_efficiency') + mod(aim.t, 'air_home_defence_factor') + mod(aim.t, 'air_interception_detect_factor')) * 0.25 * risk, 0, 0.8), power = w[2] * p[2] * (1 - 0.7 * risk) * plus(mod(t, 'air_strategic_bomber_bombing_factor')) * shield;
        x.hurt = Math.round(Math.min(0.5, x.hurt + 0.0048 * power * Math.max(0, 1 + mod(aim.t, 'industry_air_damage_factor')) / Math.max(20, factoriesOf(aim.t).all)) * 1e4) / 1e4;
      }
      for (let k = 0; k < 3; k++) losePlanes(t, k, lost[k] / guards);
      c.toll[1] = round2(c.toll[1] + sum * 0.02);
      if (sum > 1) learnFrom(t, 2, Math.min(3, sum / 100 + 0.3));
      if (c.hurt) c.hurt = Math.round(Math.max(0, c.hurt * 0.88 - 0.002) * 1e4) / 1e4;
    }
    function sailOut(t, c, side) {
      const own = t === tag && !W.ai ? c.wish : NOTHING, want = new Map(harbours(t)), hunt = new Map(), home = chief(t);
      let sum = 0;
      for (const id of shoresOf(side).by.get(t) || NONE) { const z = seaOf(id); want.set(z, (want.get(z) || 0) + 8); }
      for (const w of want.values()) sum += w;
      if (home && coastal(home)) want.set(seaOf(home), (want.get(seaOf(home)) || 0) + sum * 0.4);
      if (c.goal >= 0) want.set(c.goal, (want.get(c.goal) || 0) + sum * 0.8);
      for (const f of side.foes) for (const [z, n] of harbours(f)) hunt.set(z, (hunt.get(z) || 0) + n);
      const list = own.sea ? Object.entries(own.sea).map(([z, w]) => [Number(z), w]) : null;
      c.sea = {};
      for (const [z, w] of spread(list || want, 6)) c.sea[z] = [w, 0];
      for (const [z, w] of spread(list || hunt, Math.max(1, Math.round(4 * (1 + mod(t, 'navy_max_range_factor')))))) (c.sea[z] || (c.sea[z] = [0, 0]))[1] = w;
    }
    // How easily two fleets find each other.
    const spotting = (t, y) => clamp(1 + [[t, y], [y, t]].reduce((n, [me, foe]) => n + mod(me, 'naval_detection') + mod(me, 'spotting_chance') + mod(me, 'night_spotting_chance') * 0.3 + mod(foe, 'navy_visibility') * 0.5 + mod(foe, 'spotting_chance_against'), 0), 0.2, 3);
    // Three days at sea, for everybody: fleets that meet fight, submarines hunt convoys, escorts hunt submarines.
    function seaWar() {
      const at = new Map(), on = fighters();
      for (const t of on) {
        const { sea } = W.c[t];
        let n = null, side = null;
        for (const key in sea) {
          const p = sea[key], z = Number(key);
          n = n || navyOf(t);
          const big = n[0] * p[0], small = n[1] * p[0], under = n[2] * p[1];
          if (big + small + under <= 0.05) continue;
          side = side || sideOf(t);
          const fleets = at.get(z) || at.set(z, new Map()).get(z), f = fleets.get(side) || fleets.set(side, { side, t, big: 0, small: 0, under: 0, list: [] }).get(side);
          f.big += big; f.small += small; f.under += under; f.list.push({ t, big, small, under });
        }
      }
      const against = (side, f) => side.foes.has(f.t), beside = (side, f) => side === f.side || side.with.has(f.t), hunted = [];
      for (const [z, fleets] of [...at].sort((a, b) => a[0] - b[0])) {
        const all = [...fleets.values()];
        if (all.some(f => f.under)) hunted.push([z, all]);
        if (all.length < 2) continue;
        const lead = all.reduce((a, b) => (b.big + b.small > a.big + a.small ? b : a)), foes = all.filter(f => against(lead.side, f));
        if (!foes.length) continue;
        const a = waterOf(lead.side).get(z) || EMPTY, b = waterOf(foes[0].side).get(z) || EMPTY;
        if (a[0] > 1 && b[0] > 1 && luck() < 0.12 * spotting(lead.t, foes[0].t)) meet(z, lead, all.filter(f => beside(lead.side, f)).flatMap(f => f.list), foes.flatMap(f => f.list), a[0], b[0]);
        for (const f of all) {
          if (!f.under) continue;
          let small = 0;
          for (const g of all) if (against(f.side, g)) small += g.small;
          if (!small) continue;
          const lost = (n, x) => n + country(x.t).toll[2], before = f.list.reduce(lost, 0);
          for (const x of f.list) if (x.under) loseShips(x.t, 2, x.under * 0.015 * small / (small + x.under + 5) / Math.max(0.5, 1 + mod(x.t, 'navy_submarine_defence_factor') - mod(x.t, 'navy_visibility') * 0.5));
          const sunk = f.list.reduce(lost, 0) - before;
          for (const g of all) if (against(f.side, g)) for (const x of g.list) if (x.small) country(x.t).toll[3] = round2(country(x.t).toll[3] + sunk * x.small / small);
        }
      }
      // Convoys: everybody loses where they have ports.
      const seen = new Map();
      for (const t of on) {
        const c = W.c[t], h = harbours(t), side = sideOf(t), escort = plus(mod(t, 'convoy_escort_efficiency')), away = 1 / plus(mod(t, 'convoy_retreat_speed') * 0.5);
        let now = 0, list = seen.get(side);
        if (!list) {
          seen.set(side, list = []);
          for (const [z, all] of hunted) { let under = 0, small = 0; for (const f of all) if (against(side, f)) under += f.under; else if (beside(side, f)) small += f.small; if (under) list.push([z, under, small]); }
        }
        if (h.all) for (const [z, under, small] of list) {
          const n = h.get(z);
          if (!n) continue;
          const hit = under / (under + 1.5 * small * escort + 8) * away;
          now += hit * n / h.all;
          if (t === tag) loseBoats(under * hit * 0.2);
        }
        if (now || c.sunk) c.sunk = round2(c.sunk * 0.8 + now * 0.2);
        if (now && total(navyOf(t)) > 1) learnFrom(t, 1, 0.1);
      }
    }
    // Who gets away in time, or keeps planes and torpedoes off, loses less.
    const kept = (m) => (m.naval_retreat_chance || 0) * 0.3 + (m.naval_retreat_speed || 0) * 0.2 + (m.navy_anti_air_attack_factor || 0) * 0.2 + (m.navy_anti_air_attack || 0) * 0.05 + (m.naval_torpedo_damage_reduction_factor || 0) * 0.2 - (m.naval_hit_chance_against || 0) * 0.5 - (m.naval_critical_score_chance_factor_against || 0) * 0.2 - (m.naval_critical_effect_factor || 0) * 0.2;
    function meet(z, lead, mates, foes, a, b) {
      const dice = 0.05 + 0.1 * luck(), hurtA = dice * b / (a + b), hurtB = dice * a / (a + b), ours = [...mates, ...foes].some(x => x.t === tag), gone = [];
      let sunk = 0;  // in ships
      const suffer = (list, part) => list.reduce((n, x) => {
        const before = country(x.t).toll[2];
        const m = modifiersOf(x.t), big = x.big * part / Math.max(0.5, 1 + (m.navy_capital_ship_defence_factor || 0) + (m.naval_defense_factor || 0) + kept(m)), small = x.small * part * 1.3 / Math.max(0.5, 1 + (m.navy_screen_defence_factor || 0) + (m.naval_defense_factor || 0) + kept(m));
        gone.push(...loseShips(x.t, 0, big), ...loseShips(x.t, 1, small));
        sunk += country(x.t).toll[2] - before;
        learnFrom(x.t, 1, 1.5);
        if (x.t === tag) seasoned('sea', 6);
        return n + big + small;
      }, 0);
      const x = suffer(mates, hurtA), lost = sunk, y = suffer(foes, hurtB);
      for (const m of mates) country(m.t).toll[3] = round2(country(m.t).toll[3] + (sunk - lost) / mates.length);
      for (const f of foes) country(f.t).toll[3] = round2(country(f.t).toll[3] + lost / foes.length);
      if (!ours && x + y < 4) return;
      const list = Object.entries(tally(gone)).map(([id, n]) => `${n} ${gearName(id)}`).join(', '), won = mates.some(m => m.t === tag) ? y >= x : x > y;
      note(ours ? 'battle' : 'world', `${T('Deniz muharebesi: {0} ({1} - {2})', seaName(z), countryName(lead.t), countryName(foes[0].t))}${ours && list ? ` · ${T('Kayıp: {0}', list)}` : ''}`, ours ? { [won ? 'good' : 'bad']: 1 } : {});
    }
    /* convoys: they carry what is bought, and what troops overseas eat */
    const firstBoats = (t) => 20 + factoriesOf(t).nav * 8;
    function loseBoats(n) {
      const c = country(tag);
      let left = Math.floor(n + luck());
      if (left <= 0) return;
      c.toll[4] += Math.min(left, ownForces().boats);
      for (const id of Object.keys(c.stock)) { const g = gearOf(id); if (left > 0 && g && g.kind === 'nav' && shipSort(g.base || id) === 4) left -= takeStock(c, id, left); }
      c.boats = Math.max(0, c.boats - left);
      fewer();
    }
    function boatsNeeded() {
      const c = country(tag), side = c.wars.length ? sideOf(tag) : null;
      let n = imports(c);
      if (side) for (const id in c.arm) if (side.far.has(side.root[id])) n += sizeOf(c.arm[id]);
      return n;
    }
    function carried(t) {  // the share of what is sent by sea that arrives
      const c = country(t);
      if (!c.wars.length || !ground) return 1;
      const part = 1 - c.sunk;
      if (t !== tag) return part;
      const need = boatsNeeded();
      return need ? part * Math.min(1, ownForces().boats / need) : part;
    }

    /* commanders and doctrines

       A commander leads the troops against one enemy, a marshal all of them, an admiral the fleet. They learn from
       battles. Of the other countries it is only known how good their commanders are on the whole. A doctrine is a
       technology that is bought with experience, which comes from battles and exercises. */
    // What a trait does: a attack, d defence, armor and foot for these troops, on: for a ground, fort: against fortifications, sea and under: for ships
    const TRAITS = {
      infantry_leader: { name: T('Piyadeci'), foot: 0.06 }, panzer_leader: { name: T('Tankçı'), armor: 0.08 }, cavalry_leader: { name: T('Süvari'), foot: 0.03, armor: 0.03 },
      offensive_doctrine: { name: T('Taarruzcu'), a: 0.05 }, defensive_doctrine: { name: T('Savunmacı'), d: 0.05 }, organisational_leader: { name: T('Düzenleyici'), a: 0.02, d: 0.02 }, brilliant_strategist: { name: T('Usta plancı'), a: 0.03, d: 0.03 },
      logistics_wizard: { name: T('İkmalci'), food: 0.25 }, fortress_buster: { name: T('Kale kıran'), fort: 0.5 }, trickster: { name: T('Kurnaz'), a: 0.03, d: 0.02 }, old_guard: { name: T('Eski kuşak'), slow: 0.5 },
      trait_mountaineer: { name: T('Dağcı'), on: { mountain: 0.1, hills: 0.05 } }, desert_fox: { name: T('Çöl savaşçısı'), on: { desert: 0.1 } }, jungle_rat: { name: T('Cangıl savaşçısı'), on: { jungle: 0.1, marsh: 0.05 } }, ranger: { name: T('Ormancı'), on: { forest: 0.08 } }, urban_assault_specialist: { name: T('Şehir savaşçısı'), on: { urban: 0.1 } }, winter_specialist: { name: T('Kış savaşçısı'), winter: 0.08 },
      superior_tactician: { name: T('Usta taktikçi'), sea: 0.06 }, ironside: { name: T('Zırhlıcı'), sea: 0.05 }, fleet_protector: { name: T('Koruyucu'), sea: 0.04 }, blockade_runner: { name: T('Abluka yaran'), sea: 0.03 }, seawolf: { name: T('Deniz kurdu'), sea: 0.05 }, old_guard_navy: { name: T('Eski kuşak'), slow: 0.5 },
    };
    const LEARNED = { land: ['infantry_leader', 'panzer_leader', 'offensive_doctrine', 'defensive_doctrine', 'logistics_wizard', 'fortress_buster', 'organisational_leader', 'trait_mountaineer', 'ranger', 'urban_assault_specialist'], sea: ['superior_tactician', 'ironside', 'fleet_protector', 'seawolf'] };
    const ROLES = { corps_commander: ['land', 0], field_marshal: ['land', 1], navy_leader: ['sea', 0] };
    const TOP_SKILL = 9, nextSkill = (g) => 40 * g.s * g.s, PROMOTION = 20, NEWCOMER = 10, COMMAND_GAIN = 0.25;
    // Everybody in the country who can command, with what the files say about them.
    function enlist2(id, c = country(tag)) {
      if (c.gen[id] || play.characters[id] === undefined) return;
      const who = parse(play.characters[id]);
      for (const role in ROLES) {
        const r = get(who, role);
        if (!isList(r)) continue;
        c.gen[id] = commander(ROLES[role], r);
        if (role === 'field_marshal' && find(who, 'corps_commander')) c.gen[id].m = 1;
      }
    }
    const commander = ([k, m], r) => ({ k, m, s: clamp(Math.round(Number(get(r, 'skill', '1')) || 1), 1, TOP_SKILL), x: 0, t: words(get(r, 'traits', [])).filter(t => typeof t === 'string'), at: '' });
    const commanderName = (id) => { const g = country(tag).gen[id]; return g && g.n ? text(g.n) || g.n : personName(id); };
    const traitName = (id) => (TRAITS[id] ? TRAITS[id].name : text(id) || id.replace(/_/g, ' '));
    let nextCommander = 0;
    function newCommander([k, m], more) {
      const { gen } = country(tag);
      do nextCommander++; while (gen[`new_${nextCommander}`]);
      gen[`new_${nextCommander}`] = { k, m, s: clamp(1 + (luck() < 0.35 ? 1 : 0) + Math.round(mod(tag, k === 'sea' ? 'navy_leader_start_level' : 'army_leader_start_level')), 1, TOP_SKILL), x: 0, t: luck() < 0.4 ? [LEARNED[k][Math.floor(luck() * LEARNED[k].length)]] : [], at: '', n: k === 'sea' ? T('{0}. Filo Komutanı', nextCommander) : T('{0}. Ordu Komutanı', nextCommander), ...more };
      leads.clear();
      soon('on_unit_leader_created', thing('man', tag, `new_${nextCommander}`), tag);
      return `new_${nextCommander}`;
    }
    const leads = new Map();  // foe -> what the own commanders add there
    let leadsDay = -1;
    const NOBODY = { a: 0, d: 0, armor: 0, foot: 0, food: 0, fort: 0, on: NOTHING };
    const LEVELS = [1, 2, 3].map(n => ({ ...NOBODY, a: 0.025 * n, d: 0.025 * n }));
    const levelOf = once(t => 1 + (t.charCodeAt(0) * 7 + t.charCodeAt(1) * 3 + t.charCodeAt(2)) % 3);
    function leadOf(t, foe) {
      if (t !== tag) return LEVELS[levelOf(t) - 1];
      const month = Math.floor(W.day / 30);
      if (leadsDay !== month) { leadsDay = month; leads.clear(); }  // for the winter
      let sum = leads.get(foe);
      if (sum) return sum;
      const { gen } = country(tag), all = Object.values(gen).filter(g => g.k === 'land'), front = all.find(g => g.at === foe), top = all.find(g => g.at === '*');
      sum = { ...NOBODY, on: {} };
      const winter = [12, 1, 2].includes(dateOf(W.day)[1]);
      const add = (g, part) => {
        const able = Math.max(0, 1 + mod(t, 'skill_bonus_factor'));
        sum.a += 0.03 * g.s * part * able; sum.d += 0.03 * g.s * part * able;
        for (const id of g.t) {
          const x = TRAITS[id];
          if (!x) continue;
          for (const k of ['a', 'd', 'armor', 'foot', 'food', 'fort']) sum[k] += (x[k] || 0) * part;
          for (const k in x.on) sum.on[k] = (sum.on[k] || 0) + x.on[k] * part;
          if (x.winter && winter) { sum.a += x.winter * part; sum.d += x.winter * part; }
        }
      };
      if (front) add(front, 1);
      if (top) add(top, front ? 0.4 : 0.7);
      leads.set(foe, sum);
      return sum;
    }
    // How much better a fleet fights under its admiral
    function admiral(t) {
      if (t !== tag) return 1 + 0.03 * levelOf(t);
      let best = 1;
      const { gen } = country(tag);
      for (const id in gen) { const g = gen[id]; if (g.k === 'sea' && g.at) best = Math.max(best, 1 + 0.03 * g.s + g.t.reduce((n, x) => n + ((TRAITS[x] || {}).sea || 0), 0)); }
      return best;
    }
    function seasoned(k, n, foe = '') {
      const { gen } = country(tag);
      for (const id in gen) {
        const g = gen[id];
        if (g.k !== k || !g.at || g.s >= TOP_SKILL || (k === 'land' && g.at !== '*' && g.at !== foe)) continue;
        g.x = round2(g.x + n * (g.at === '*' ? 0.5 : 1) * (g.t.some(x => (TRAITS[x] || {}).slow) ? 0.5 : 1));
        if (g.x < nextSkill(g)) continue;
        g.x = 0; g.s++;
        soon('on_unit_leader_level_up', thing('man', tag, id), tag);
        const open = LEARNED[k].filter(x => !g.t.includes(x)), fresh = g.s % 2 && open.length ? open[Math.floor(luck() * open.length)] : '';
        if (fresh) g.t.push(fresh);
        leads.clear();
        note('hire', `${T('{0} tecrübe kazandı: beceri {1}', plain(commanderName(id)), g.s)}${fresh ? ` · ${traitName(fresh)}` : ''}`);
      }
    }
    // The best commanders go where most of the enemy stands.
    function assignCommanders() {
      const c = country(tag), size = new Map(c.wars.map(f => [f, 0]));
      for (const f of sideOf(tag).front) if (c.arm[f.id]) for (const x of f.foes) { const h = holder(x); if (size.has(h)) size.set(h, size.get(h) + 1); }
      const list = (k) => Object.keys(c.gen).filter(id => c.gen[id].k === k).sort((a, b) => c.gen[b].s - c.gen[a].s || (a < b ? -1 : 1)), fronts = [...size.values()].filter(Boolean).length;
      if (c.cp >= 40 && list('land').length < Math.min(6, fronts + 1)) hireCommander('corps_commander');
      if (c.cp >= 40 && !list('sea').length && total(ownForces().navy) > 5) hireCommander('navy_leader');
      const best = list('land')[0];
      if (c.cp >= 50 && best && !list('land').some(id => c.gen[id].m)) promote(best);
      const land = list('land'), sea = list('sea');
      for (const id of [...land, ...sea]) c.gen[id].at = '';
      if (sea.length) c.gen[sea[0]].at = '*';
      const top = land.find(id => c.gen[id].m);
      if (top) c.gen[top].at = '*';
      const rest = land.filter(id => id !== top);
      for (const [foe] of [...size].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1))) { const id = rest.shift(); if (!id) break; c.gen[id].at = foe; }
      leads.clear();
    }
    function assign(id, at) {  // by the player: one for each place
      const { gen } = country(tag), g = gen[id];
      if (!g || (at === '*' && g.k === 'land' && !g.m)) return false;
      if (at) for (const x in gen) if (gen[x].k === g.k && gen[x].at === at) gen[x].at = '';
      g.at = at;
      leads.clear(); pacts++;
      return true;
    }
    function hireCommander(k) { const c = country(tag); if (c.cp < NEWCOMER || !ROLES[k]) return ''; c.cp -= NEWCOMER; return newCommander(ROLES[k]); }
    function promote(id) { const c = country(tag), g = c.gen[id]; if (!g || g.m || g.k !== 'land' || g.s < 3 || c.cp < PROMOTION) return false; c.cp -= PROMOTION; g.m = 1; return true; }

    const FIELDS = ['army', 'navy', 'air'];
    const learnFrom = (t, k, n) => { const { xp } = country(t); xp[k] = clamp(round2(xp[k] + n * Math.max(0, 1 + mod(t, `experience_gain_${FIELDS[k]}_factor`))), 0, 500); };
    const DOCTRINE_WORDS = { army: 'land', navy: 'naval', air: 'air' };
    const cheaper = (c, d, id) => { let best = null; for (const x of c.less) if ((!x.cats.length || x.cats.some(k => k === id || k === d.folder || (d.cats || []).includes(k))) && (!best || x.by > best.by)) best = x; return best; };
    function doctrinePrice(t, d, id) {
      const c = country(t), less = cheaper(c, d, id);
      return Math.max(0, Math.round((d.xp ?? 100) * Math.max(0.1, 1 + mod(t, `${DOCTRINE_WORDS[d.doc] || d.doc}_doctrine_cost_factor`)) * (1 - (less ? less.by : 0))));
    }
    // Exercises burn fuel, so they stop before the store is empty, and in a war.
    function planDrill(c) {
      const full = c.fu ? c.fu[0] / Math.max(1, c.fu[3]) : 1;
      if (c.wars.length || full < 0.4) { c.drill = [0, 0, 0]; return; }
      if (full > 0.75) { const k = [0, 1, 2].filter(x => !c.drill[x] && c.xp[x] < 200).sort((a, b) => c.xp[a] - c.xp[b])[0]; if (k !== undefined) c.drill[k] = 1; }
    }
    const doctrineOpen = (t, x) => within(x, country(t).tech);
    function adopt(t, id) {
      const c = country(t), d = docs.get(id), at = docList.find(x => x.id === id), k = d ? FIELDS.indexOf(d.doc) : -1;
      if (k < 0 || !doctrineOpen(t, at) || (t === tag && docAllowed(id)(self()) === false)) return false;
      const price = doctrinePrice(t, d, id), less = cheaper(c, d, id);
      if (c.xp[k] < price) return false;
      c.xp[k] = round2(c.xp[k] - price);
      if (less && --less.n <= 0) c.less.splice(c.less.indexOf(less), 1);
      addTech(t, id);
      if (t === tag) { W.hist2.push([W.day, 'd', id]); if (d.on_research_complete) effects(parse(d.on_research_complete))(self()); note('tech', T('Yeni doktrin: {0}', plain(text(id) || id))); }
      return true;
    }
    // Everybody goes on with what they have begun; the first step is a matter of taste.
    function planDoctrines(t) {
      const { xp, tech } = country(t);
      for (let k = 0; k < 3; k++) {
        if (xp[k] < 40) continue;
        const open = docList.filter(x => docs.get(x.id).doc === FIELDS[k] && within(x, tech));
        if (!open.length) continue;
        const next = open.find(x => x.from), pick2 = next || open[levelOf(t) % open.length];
        adopt(t, pick2.id);
      }
    }

    /* what the page shows of it, and what the player can order */
    const sideViews = (what, z) => {  // ours and theirs over a region or on a sea
      const c = country(tag), read = what === 'sky' ? skyOf : waterOf, mine = read(sideOf(tag)).get(z) || EMPTY, theirs = [0, 0, 0];
      for (const s of new Set(c.wars.map(sideOf))) (read(s).get(z) || EMPTY).forEach((n, k) => { theirs[k] += n; });
      return [mine, theirs];
    };
    const quality = (year) => Math.max(0.3, 1 + 0.05 * (year - 1936));
    const biggest = (what, k) => country(tag).wars.map(t => ({ tag: t, name: countryName(t), n: what(t).map(Math.round) })).filter(x => total(x.n)).sort((a, b) => total(b.n) - total(a.n)).slice(0, k);
    function airView() {
      const c = country(tag), { wing, year } = ownForces(), list = new Map(), war = c.wars.length > 0;
      if (war) {
        const side = sideOf(tag), seen = new Set(Object.keys(c.fly).map(Number)), fights = new Map();
        for (const id in W.bat) { const z = regionOf(Number(id)); if (myPart(Number(id), W.bat[id])) seen.add(z); fights.set(z, (fights.get(z) || 0) + 1); }
        for (const f of side.front) seen.add(regionOf(f.id));
        for (const z in c.wish.air) seen.add(Number(z));
        for (const f of side.foes) for (const z in country(f).fly) if (seen.size < 40) seen.add(Number(z));
        for (const z of seen) { const [a, b] = sideViews('sky', z); list.set(z, { z, name: regionName(z), ours: a.map(Math.round), theirs: b.map(Math.round), up: rate(a[0], b[0], 20), share: c.fly[z] || EMPTY, fights: fights.get(z) || 0, wish: (c.wish.air || NOTHING)[z] || 0, at: airMap().heads[z] }); }
      }
      return {
        known: warKnown, war, wing: wing.map(Math.round), quality: quality(year), year: Math.round(year), hurt: c.hurt, raid: Boolean(c.raid), order: c.wish.raid || '', byHand: Boolean(c.wish.air), dry: dryness(c), lost: Math.round(c.toll[0]), shot: Math.round(c.toll[1]), ace: plus(mod(tag, 'air_attack_factor')),
        enemies: biggest(wingOf, 5), regions: [...list.values()].sort((a, b) => (b.share[0] + b.share[1]) - (a.share[0] + a.share[1]) || b.fights - a.fights || total(b.theirs) - total(a.theirs) || a.z - b.z).slice(0, 14),
      };
    }
    function seaView() {
      const c = country(tag), { navy, boats } = ownForces(), war = c.wars.length > 0, list = [], count = (lumped() ? navy : c.navy || EMPTY).map((n, k) => Math.round(n / SHIP_SIZE[k]));
      for (const id in c.stock) { const g = gearOf(id), k = g && g.kind === 'nav' ? shipSort(g.base || id) : 4; if (k < 4) count[k - 1] += Math.floor(c.stock[id]); }
      if (war && ground) {
        const own = harbours(tag), seen = new Set([...Object.keys(c.sea).map(Number), ...own.keys(), ...Object.keys(c.wish.sea || NOTHING).map(Number)]);
        for (const f of sideOf(tag).foes) for (const z in country(f).sea) if (seen.size < 40) seen.add(Number(z));
        for (const z of seen) { const [a, b] = sideViews('wet', z); list.push({ z, name: seaName(z), ours: a.map(Math.round), theirs: b.map(Math.round), up: rate(a[0], b[0], 3), share: c.sea[z] || [0, 0], home: own.has(z), wish: (c.wish.sea || NOTHING)[z] || 0, at: seaMap().heads[z] }); }
      }
      return {
        known: warKnown, map: Boolean(ground), war, count, navy: navy.map(Math.round), boats: Math.round(boats), need: boatsNeeded(), carried: carried(tag), sunk: c.sunk, dry: dryness(c), byHand: Boolean(c.wish.sea), goal: c.goal >= 0 ? seaName(c.goal) : '', admiral: admiral(tag),
        lost: Math.round(c.toll[2]), won: Math.round(c.toll[3]), convoys: Math.round(c.toll[4]), enemies: biggest(shipsOf, 5), seas: list.sort((a, b) => b.share[0] - a.share[0] || b.share[1] - a.share[1] || total(b.theirs) - total(a.theirs) || a.z - b.z),
        list: Object.entries(c.stock).map(([id, n]) => ({ id, n, g: gearOf(id) })).filter(x => x.g && x.g.kind === 'nav' && x.n > 0).map(x => ({ name: gearName(x.id), n: x.n, sort: shipSort(x.g.base || x.id) })).sort((a, b) => a.sort - b.sort || b.n - a.n),
      };
    }
    function fuelView() {
      if (!fuelKnown) return null;
      const c = country(tag), fu = c.fu || [fuelRoom(tag)], use = fuelUsed(tag), made = fuelMade(tag), used = use.army + use.sea + use.air;
      return { have: fu[0], room: fuelRoom(tag), made, used, dry: dryness(c), parts: use, days: used > made ? Math.floor(fu[0] / (used - made)) : null };
    }
    // What the player wants: how much weight a region or a sea gets, 0 to 3. Nothing chosen: the computer shares out.
    // It begins with what the computer has done, so that one choice does not call everybody else home.
    function takeOver(what) {
      const c = country(tag), ports = what === 'air' ? NONE : [...harbours(tag)], home = what === 'air' ? regionOf(chief(tag)) : ports.reduce((a, b) => (b[1] > a[1] ? b : a), [-1, 0])[0], now = Object.entries(what === 'air' ? c.fly : c.sea).map(([z, p]) => [z, Math.max(p[0], p[1])]).filter(x => x[1] > 0), top = Math.max(...now.map(x => x[1]), 0);
      if (!c.wish[what]) c.wish[what] = now.length ? Object.fromEntries(now.map(([z, n]) => [z, clamp(Math.round(n / top * 3), 1, 3)])) : home < 0 ? {} : { [home]: 1 };
    }
    function wish(what, z, n) {
      takeOver(what);
      const c = country(tag), { [z]: _old, ...rest } = c.wish[what] || NOTHING, next = n > 0 ? { ...rest, [z]: Math.min(3, n) } : rest;
      c.wish[what] = next;  // nothing wanted anywhere: they stay at their bases
      reshare(c);
    }
    function wishRaid(to) { const c = country(tag); if (to) c.wish.raid = to; else delete c.wish.raid; reshare(c); }
    function leaveTo(what) { const c = country(tag); delete c.wish[what]; reshare(c); }
    function reshare(c) {
      if (!c.wars.length) return;
      const side = sideOf(tag);
      crowd = null;  // the battles of this moment, as after loading
      flyOut(tag, c, side);
      if (ground) sailOut(tag, c, side);
      pacts++;
    }
    // For the map: who has the sky over a state, or the water at it, from -1 to 1. Null: nobody is there.
    function whose(what) {
      const all = new Map(), sky = what === 'sky', few = sky ? 20 : 3, war = country(tag).wars.length > 0;
      return (id) => {
        if (!war || (!sky && !coastal(id))) return null;
        const z = sky ? regionOf(id) : seaOf(id);
        if (!all.has(z)) { const [a, b] = sideViews(what, z); all.set(z, a[0] + b[0] > 0.5 ? rate(a[0], b[0], few) : null); }
        return all.get(z);
      };
    }
    const placeName = (what, id) => plain(what === 'sky' ? regionName(regionOf(id)) : coastal(id) ? seaName(seaOf(id)) : '');
    function commandersView() {
      const c = country(tag), say = (x) => { const d = TRAITS[x]; return d ? traitSays(d) : ''; };
      const list = Object.entries(c.gen).map(([id, g]) => ({ id, name: plain(commanderName(id)), kind: g.k, marshal: Boolean(g.m), skill: g.s, share: g.s >= TOP_SKILL ? 1 : clamp(g.x / nextSkill(g), 0, 1), at: g.at, atName: g.at === '*' ? '' : g.at ? countryName(g.at) : '', traits: g.t.map(x => ({ name: traitName(x), says: say(x) })), can: { promote: g.k === 'land' && !g.m && g.s >= 3 } }));
      return { known: warKnown && armyKnown, cp: c.cp, gain: ((armyKnown ? COMMAND_GAIN : 0) + mod(tag, 'command_power_gain')) * Math.max(0, 1 + mod(tag, 'command_power_gain_mult')), price: NEWCOMER, promotion: PROMOTION, auto: !W.hand, enemies: c.wars.map(t => ({ tag: t, name: countryName(t) })), list: list.sort((a, b) => (a.kind === b.kind ? 0 : a.kind === 'land' ? -1 : 1) || b.marshal - a.marshal || b.skill - a.skill || (a.id < b.id ? -1 : 1)) };
    }
    const TERRAIN_NAMES = { plains: T('Ova'), forest: T('Orman'), hills: T('Tepelik'), mountain: T('Dağ'), urban: T('Şehir'), jungle: T('Cengel'), marsh: T('Bataklık'), desert: T('Çöl') };
    const terrainName = (id) => TERRAIN_NAMES[id] || id;
    const share100 = (n) => `${n > 0 ? '+' : ''}${Math.round(n * 100)}%`;
    const traitSays = (d) => [d.a && T('saldırı {0}', share100(d.a)), d.d && T('savunma {0}', share100(d.d)), d.foot && T('piyade {0}', share100(d.foot)), d.armor && T('zırhlı {0}', share100(d.armor)), d.food && T('ikmal eksiğinin etkisi {0}', share100(-d.food)), d.fort && T('istihkâmın etkisi {0}', share100(-d.fort)), d.winter && T('kışın {0}', share100(d.winter)), d.sea && T('donanma {0}', share100(d.sea)), d.slow && T('yarı hızla tecrübe kazanır'), ...Object.entries(d.on || NOTHING).map(([k, n]) => `${terrainName(k)} ${share100(n)}`)].filter(Boolean).join(', ');
    function doctrinesView() {
      const c = country(tag), ways = new Map(), x = self();
      for (const d of docList) {
        const t = docs.get(d.id), key = `${t.doc} ${t.folder || ''}`, w = ways.get(key) || ways.set(key, { kind: t.doc, id: t.folder || '', name: plain(text(t.folder || '')) || (t.folder || '').replace(/_/g, ' '), steps: [] }).get(key);
        const has = Boolean(c.tech[d.id]), open = !has && doctrineOpen(tag, d) && docAllowed(d.id)(x) !== false, price = has ? 0 : doctrinePrice(tag, t, d.id);
        w.steps.push({ id: d.id, name: plain(text(d.id) || d.id), has, open, price, can: open && c.xp[FIELDS.indexOf(t.doc)] >= price, shut: !has && d.xor.some(y => c.tech[y]) });
      }
      return { auto: Boolean(W.auto.doctrine), fuel: fuelKnown, xp: FIELDS.map((k, i) => ({ kind: k, n: c.xp[i], drill: Boolean(c.drill[i]) })), ways: [...ways.values()].filter(w => FIELDS.includes(w.kind)).map(w => ({ ...w, begun: w.steps.some(s => s.has), shut: !w.steps.some(s => s.has) && !w.steps.some(s => s.open) })) };
    }

    /* supply: what a state can carry, and whether anything reaches it */
    const carries = (id, t) => { const s = stateOf(id), b = s.b.infrastructure; return (6 + 4 * (b === undefined ? 1 : b) + 2 * (s.b.rail_way || 0) + worthOf(s) / 5) * (holder(id) === t || friends(t, holder(id)) ? (s.owner === holder(id) ? 1 : 0.7) : 0.6) * Math.max(0.2, 1 - mod(t, 'supply_consumption_factor')) * Math.max(0.1, 1 + mod(t, 'supply_factor')) + (loud || s.dyn || s.sm ? localFood(s, id, t) : 0); };
    // What modifiers of the state itself add, in divisions.
    const localFood = (s, id, t) => { const m = stateMods(s); return Math.max(-20, (m.local_supplies || 0) + (holder(id) === t ? m.local_supplies_for_controller || 0 : atWar(t, holder(id)) ? m.enemy_local_supplies || 0 : 0)); };
    function fed(t, id) {
      const side = sideOf(t), root = side.root[id];
      let n = 0;
      for (const [x, a] of postedAt(id)) if (side.with.has(x)) n += sizeOf(a);
      const share = Math.min(1, carries(id, t) / Math.max(1, n));
      return root >= 0 && !side.fed.has(root) ? Math.min(0.25, share) : side.far.has(root) ? share * (0.4 + 0.6 * carried(t)) : share;
    }

    const foodOf = (t, id, a) => a.f ?? (a.f = Math.round(fed(t, id) * 100) / 100);  // looked at again every third day

    /* a battle */
    const ORG_HIT = RULE('LAND_COMBAT_ORG_DAMAGE_MODIFIER', 0.053) * (RULE('LAND_COMBAT_ORG_DICE_SIZE', 4) + 1) / 2, STR_HIT = RULE('LAND_COMBAT_STR_DAMAGE_MODIFIER', 0.06) * (RULE('LAND_COMBAT_STR_DICE_SIZE', 2) + 1) / 2;
    const HIT_LOW = clamp(1 - RULE('BASE_CHANCE_TO_AVOID_HIT', 90) / 100, 0.01, 1), HIT_HIGH = clamp(1 - RULE('CHANCE_TO_AVOID_HIT_AT_NO_DEF', 60) / 100, 0.01, 1);
    const HARD_GROUND = { plains: 0, desert: 0, forest: -0.15, hills: -0.25, jungle: -0.3, marsh: -0.4, urban: -0.3, mountain: -0.5 };
    const WIDTH = { plains: 70, desert: 70, forest: 60, hills: 70, jungle: 60, marsh: 50, urban: 80, mountain: 50 };
    const PLACES = 3;  // a state is fought for in about so many places at once...
    const DEPTH = 0.45;  // ...and is several provinces deep, so that it does not fall with the first battle

    // Whose land it is fought for, as the names of modifiers tell it apart.
    const LANDS = { core: ['army_core_attack_factor', 'army_core_defence_factor'], claim: ['army_claim_attack_factor', 'army_claim_defence_factor'], other: ['army_non_core_attack_factor', 'army_non_core_defence_factor'] };
    const landWord = (s, t, attacks) => LANDS[s.cores.includes(t) ? 'core' : s.clm && s.clm.includes(t) ? 'claim' : 'other'][attacks ? 0 : 1];
    const against = (m, attacks, foe, great, s) => (attacks ? (m[great ? 'army_attack_against_major_factor' : 'army_attack_against_minor_factor'] || 0) + (m[`attack_bonus_against@${foe}`] || 0) + (s.cores.includes(foe) ? m[`attack_bonus_against_cores@${foe}`] || 0 : 0)
      : (m[great ? 'army_defence_against_major_factor' : 'army_defence_against_minor_factor'] || 0) + (m[`defense_bonus_against@${foe}`] || 0));
    let winterDay = -1, winterNow = false;
    const isWinter = () => { if (winterDay !== W.day) { winterDay = W.day; winterNow = [12, 1, 2].includes(dateOf(W.day)[1]); } return winterNow; };

    const walls = (foe, key) => (foe ? Math.max(0, 1 + mod(foe, key)) : 1);
    const shipGuns = (t) => clamp(mod(t, 'shore_bombardment_bonus') * 0.25, -0.2, 0.3);
    // Whether the defenders of a coast are attacked from the sea only.
    const landedOn = (target) => { const b = W.bat[target]; return Boolean(b && ground) && !Object.keys(b.from).some(k => (nearTo.get(target) || NONE).includes(Number(k.slice(4)))); };
    // One side of a battle, added up. list: [{ t, id, a }]
    function force(list, target, attacks, foe) {
      const f = { aa: 0, sa: 0, ha: 0, de: 0, br: 0, hp: 0, hpNow: 0, og: 0, ogNow: 0, wd: 0, hd: 0, ap: 0, ar: 0, n: 0 }, land = terrainOf(target), s = stateOf(target), great = Boolean(foe) && isGreat(foe);
      for (const x of list) {
        const { t, id, a } = x, m = modifiersOf(t), lead = leadOf(t, foe), fed2 = foodOf(t, attacks ? id : target, a), hungry = 0.6 * (1 - fed2) * (1 - lead.food), food = clamp(1 - (hungry && (m.out_of_supply_factor || m.supply_combat_penalties_on_core_factor) ? hungry * Math.max(0, 1 + (m.out_of_supply_factor || 0) + (s.cores.includes(t) ? m.supply_combat_penalties_on_core_factor || 0 : 0)) : hungry), 0.1, 1), dry = dryness(country(t)), core = s.cores.includes(t), sea = attacks && ground && !(nearTo.get(target) || NONE).includes(id);
        const own = 1 + (attacks ? lead.a : lead.d) + (lead.on[land] || 0) + (attacks ? (m.army_attack_factor || 0) + (m.offence || 0) + (m.land_night_attack || 0) * 0.5 : (m.army_defence_factor || 0) + (m.defence || 0)) + (m[landWord(s, t, attacks)] || 0) + (foe ? against(m, attacks, foe, great, s) : 0) + ((m.recon_factor || 0) + (m.coordination_bonus || 0)) * 0.1 + (sea ? (m.amphibious_invasion || 0) - (m.naval_invasion_penalty || 0) + (foe ? stateMods(s).amphibious_invasion_against || 0 : 0) : !attacks && coastal(target) && landedOn(target) ? m.amphibious_invasion_defence || 0 : 0);
        const kinds = kindMods(m), piercing = attacks ? Math.max(0, 1 + (m.breakthrough_factor || 0) + (foe ? (m[great ? 'army_breakthrough_against_major_factor' : 'army_breakthrough_against_minor_factor'] || 0) + (m[`breakthrough_bonus_against@${foe}`] || 0) : 0)) : 1, hard = (HARD_GROUND[land] || 0) * Math.max(0, 1 - (m.terrain_penalty_reduction || 0));
        const ready = attacks ? Math.min((0.3 + (m.max_planning || 0)) * Math.max(0, 1 + (m.max_planning_factor || 0)), a.g * 0.02 * (1 + (m.planning_speed || 0))) : Math.min((5 + (m.max_dig_in || 0)) * Math.max(0, 1 + (m.max_dig_in_factor || 0)), a.g * (1 + (m.dig_in_speed || 0)) * Math.max(0, 1 + (m.dig_in_speed_factor || 0))) * 0.02;
        for (const name in a.d) {
          const v = mightOf(t, name), n = a.d[name], extra = v.on[land] || NONE, wet = sea ? v.on.amphibious || NONE : NONE;
          const type = attacks ? shared(kinds.attack, v.by, 0) : shared(kinds.defence, v.by, 1);
          const led = v.hd > 0.4 ? lead.armor : lead.foot;
          let by = Math.max(0.1, own + type + led + ready + ((attacks ? extra[0] : extra[1]) || 0)) * food * a.h;
          if (dry && v.fu) by *= 1 - 0.5 * dry * Math.min(1, v.fu / 2);
          if (attacks) by *= Math.max(0.1, 1 + hard - Math.min(0.75, (s.b.bunker || 0) * 0.08) * (1 - lead.fort) * walls(foe, 'land_bunker_effectiveness_factor')) * (sea ? Math.max(0.2, 0.4 + (wet[0] || 0) - Math.min(0.2, (s.b.coastal_bunker || 0) * 0.05) * walls(foe, 'coastal_bunker_effectiveness_factor') + shipGuns(t)) : 1);
          f.sa += v.sa * n * by; f.ha += v.ha * n * by; f.de += v.de * n * by; f.br += v.br * n * by * piercing;
          const og = Math.max(1, v.og + (m.army_org || 0)) * n * Math.max(0.2, 1 + (m.army_org_factor || 0) + (kinds.max_org.length ? shared(kinds.max_org, v.by, 2) : 0)), hp = v.hp * Math.max(0.1, 1 + (m.army_strength_factor || 0));
          f.og += og; f.ogNow += og * a.o; f.hp += hp * n; f.hpNow += hp * n * a.h; f.wd += v.wd * n * Math.max(0.3, 1 + (m.combat_width_factor || 0)); f.hd += v.hd * n; f.ap += v.ap * n; f.ar += v.ar * n; f.aa += v.aa * n; f.n += n;
        }
      }
      if (f.n) { f.hd /= f.n; f.ap /= f.n; f.ar /= f.n; f.aa /= f.n; }
      return f;
    }
    // What a day of fighting costs each side: shares of the organisation and of the strength of the whole force.
    // Troops behind the line replace the tired ones sooner with a better rate.
    const joins = (t) => (t ? Math.max(0.5, 1 + 2 * mod(t, 'land_reinforce_rate') + 0.5 * mod(t, 'initiative_factor')) : 1);
    function exchange(A, D, target) {
      const x = A.length ? A[0].t : '', y = D.length ? D[0].t : holder(target), a = force(A, target, true, y), d = force(D, target, false, x);
      const sky = x && D.length ? airOver(x, y, target) : CLEAR, [up, down] = sky.up >= 0 ? [x, y] : [y, x];
      const air = sky.up * 0.2 * (sky.up ? Math.max(0, 1 + mod(up, 'army_bonus_air_superiority_factor')) * Math.max(0, 1 + mod(down, 'enemy_army_bonus_air_superiority_factor')) : 1), helpA = fromAbove(sky.mine, sky.up, d.aa, target) * (sky.mine ? Math.max(0, 1 - mod(y, 'cas_damage_reduction')) * Math.max(0, 1 + mod(x, 'ground_attack_factor') + mod(x, 'air_close_air_support_org_damage_factor') * 0.5 + mod(x, 'air_cas_present_factor')) : 1), helpD = fromAbove(sky.theirs, -sky.up, a.aa, target) * (sky.theirs ? Math.max(0, 1 - mod(x, 'cas_damage_reduction')) * Math.max(0, 1 + mod(y, 'ground_attack_factor') + mod(y, 'air_close_air_support_org_damage_factor') * 0.5 + mod(y, 'air_cas_present_factor')) : 1);
      const room = PLACES * ((WIDTH[terrainOf(target)] || 70) + 35 * (new Set(A.map(x => x.id)).size - 1)), inA = Math.min(1, room * joins(x) / a.wd), inD = Math.min(1, room * joins(y) / Math.max(1, d.wd));
      const blows = (by, inBy, to, guard, more) => { const n = (by.sa * (1 - to.hd) + by.ha * to.hd) * inBy * (1 + more) * (to.ar > by.ap ? 0.6 : 1), low = Math.min(n, guard); return (HIT_LOW * low + HIT_HIGH * (n - low)) / 10 * 24; };
      const onD = blows(a, inA, d, d.de * inD * (1 - Math.max(0, air)), air + helpA), onA = blows(d, inD, a, a.br * inA * (1 + Math.min(0, air)), helpD - air);
      return { a, d, orgA: onA * ORG_HIT * DEPTH / a.og, orgD: onD * ORG_HIT * DEPTH / Math.max(1, d.og), strA: onA * STR_HIT * DEPTH / a.hp, strD: onD * STR_HIT * DEPTH / Math.max(1, d.hp) };
    }
    // How long each side would last: above 1 the attackers do.
    function oddsOf(A, D, target) {
      if (!A.length) return 0;
      if (!D.length) return 99;
      const x = exchange(A, D, target), a = x.a.ogNow / x.a.og / Math.max(1e-6, x.orgA), d = x.d.ogNow / Math.max(1, x.d.og) / Math.max(1e-6, x.orgD);
      return clamp(a / Math.max(1e-6, d), 0, 99);
    }
    const defendersOf = (target, by) => { const out = []; for (const [t, a] of postedAt(target)) if (atWar(t, by)) out.push({ t, id: target, a }); return out; };
    const attackersOf = (target, b) => { const out = []; for (const k in b.from) { const t = k.slice(0, 3), id = Number(k.slice(4)), a = country(t).arm[id]; if (a) out.push({ t, id, a }); } return out; };

    function luck() {  // apart from random(): a war does not change what the rest of the game draws
      W.dice = (Math.imul(W.dice || W.seed ^ 0x5bd1e995, 1664525) + 1013904223) | 0;
      return (W.dice >>> 0) / 4294967296;
    }
    /* occupation: whose people belong to somebody else, goes along with the new masters over the years, or against them */
    // Its holder has a core there now: nothing to settle any more.
    function athome(s, id) { if (taken(s) && s.cores.includes(holder(id))) { delete s.cmp; delete s.rst; } }
    const firstOwner = (id) => W.home[id] || (baseStates.get(id) || {}).owner;
    // Somebody else moves in: it begins anew. Its own people and the country that had it on the first day are at home.
    function settleIn(s, id, t) {
      if (!W.running) return;
      if (!s.cores.length || s.cores.includes(t) || firstOwner(id) === t) { delete s.cmp; delete s.rst; } else { s.cmp = clamp(100 * mod(t, 'starting_compliance'), 0, 100); s.rst = 10; }
    }
    // Who could free it: the country it belongs to while that fights, or a friend at its side.
    function hopeOf(s, h) {
      const own = s.con ? s.owner : s.cores.find(x => peek(x) && atWar(x, h));
      if (!own || !atWar(own, h)) return '';
      return !country(own).out ? own : country(h).wars.find(x => !country(x).out && friends(x, own)) || '';
    }
    const RESTLESS = 65;
    // Every country has a day in four weeks of its own: what it holds is then counted anew once, not every day.
    function occupation() {
      const now = W.day % 28;
      for (const h in W.c) if (turnOf(h) % 28 === now) hold(h);
    }
    function hold(h) {
      let list = null;
      for (const id of heldBy(h)) { const s = W.s[id]; if (s && taken(s) && !s.cores.includes(h)) (list || (list = [])).push(id); }
      if (!list) return;
      const c = W.c[h], own = holdOf(h);
      for (const id of list) {
        const { hope, guarded, cmp, rst, gain, goal, up, down, toll } = moodOf(id, h, own), s = W.s[id], w = writeState(id);
        w.cmp = round2(clamp(cmp + gain, 0, 100));
        w.rst = round2(goal > rst ? Math.min(goal, rst + up) : Math.max(goal, rst - down));
        if (w.rst > 25) {  // guards that do not come home
          const men = Math.round((w.rst - 25) * (s.mp || 0) / 1e6 * toll);
          if (h === tag) c.mp -= men;  // what the others have lost is taken off when their men are counted
          c.dead = (c.dead || 0) + men;
        }
        if (w.rst >= RESTLESS && hope && !guarded && warKnown && luck() < 0.25) rise(id, h, hope);
      }
    }
    // Where compliance and resistance of a state go in four weeks. Scripts can switch the resistance on or off for good.
    function moodOf(id, h = holder(id), own = holdOf(h)) {
      const s = stateOf(id), hope = hopeOf(s, h), home = s.cores[0], guarded = warKnown && postedAt(id).some(([t]) => t === h || friends(t, h));
      const cmp = s.cmp || 0, rst = s.rst || 0, most = s.owner === h ? 85 : 55, m = stateMods(s);
      const gain = own.still || m.no_compliance_gain ? 0 : (most - cmp) * 0.045 * Math.max(0, own.pace + (m.compliance_growth || 0) + (home ? mod(home, 'compliance_growth_on_our_occupied_states') : 0)) + own.gain + 28 * (m.compliance_gain || 0);
      const goal = s.rsf === -1 ? 0 : clamp(own.goal + 100 * (m.resistance_target || 0) + (hope ? 30 : 0) - cmp * 0.6 - (guarded ? 20 : 0) + (home ? 100 * mod(home, 'resistance_target_on_our_occupied_states') : 0), s.rsf ? 10 : 0, 100);
      return { hope, guarded, cmp, rst, gain, goal, up: own.rise * Math.max(0, 1 + (m.resistance_growth || 0) + (home ? mod(home, 'resistance_growth_on_our_occupied_states') : 0)),
        down: 5 * Math.max(0, 1 + own.calm + (m.resistance_decay || 0) + (home ? mod(home, 'resistance_decay_on_our_occupied_states') : 0)),
        // What the resistance costs the guards: how many there have to be, how well they are protected, how bold the others are.
        toll: own.toll * Math.max(0, 1 + (m.resistance_damage_to_garrison || 0) + (m.required_garrison_factor || 0) + (m.resistance_activity || 0) + (home ? mod(home, 'resistance_damage_to_garrison_on_our_occupied_states') : 0)) };
    }
    // What is the same in every state that a country holds.
    function holdOf(h) {
      const nature = natureOf(h);
      return {
        still: mod(h, 'no_compliance_gain') > 0, pace: 1 + mod(h, 'compliance_growth'), gain: 28 * mod(h, 'compliance_gain'), rise: 6 * Math.max(0, 1 + mod(h, 'resistance_growth')), calm: mod(h, 'resistance_decay'), toll: Math.max(0, 1 + mod(h, 'resistance_damage_to_garrison') + mod(h, 'required_garrison_factor') + mod(h, 'resistance_activity')) * Math.max(0, 1 + mod(h, 'resistance_garrison_penetration_chance')),
        goal: 42 + (nature === 'f' || nature === 'c' ? 10 : 0) + (W.c[h].st < 0.4 ? 10 : 0) + 100 * mod(h, 'resistance_target'),
      };
    }
    function rise(id, h, by) {
      const c = country(h), { owner, con } = stateOf(id);
      if (by !== owner && !stateOf(id).cores.includes(by)) {  // to a friend: the strongest on this side of the world
        const help = c.wars.filter(x => !country(x).out && friends(x, by));
        by = strongest(help.filter(x => !abroad(chief(x), id))) || strongest(help) || by;
      }
      if (!setHolder(id, by)) return;
      note(h === tag || by === tag ? 'war' : 'world', T('Ayaklanma: {0}. Eyalet artık {1} elinde.', plain(stateName(id)), countryName(by)), h === tag ? { bad: 1 } : by === tag ? { good: 1 } : {});
      if (W.day - (c.riot || -999) > 200) { c.riot = W.day; tell({ k: 'rising', a: stateOf(id).cores.find(x => countryName(x) !== x) || (con ? owner : by), b: h, id }); }
    }

    // Goes for a state: marches in where nobody stands, or fights.
    // Takes a stack out of its attack; without anybody left there is no battle.
    function callOff(target, key) { const { from } = W.bat[target]; delete from[key]; if (!Object.keys(from).length) delete W.bat[target]; }
    function strikeAt(t, target, froms) {
      const c = country(t);
      if (!atWar(t, holder(target))) return false;
      const b = W.bat[target] && atWar(W.bat[target].by, t) ? null : W.bat[target];
      if (W.bat[target] && !b) return false;  // somebody else fights there
      const ready = froms.filter(id => c.arm[id] && c.arm[id].o > 0.15);
      if (!ready.length) return false;
      if (!defendersOf(target, t).length) {
        if (c.mov.some(m => m.to === target && m.take)) return true;
        const from = ready.reduce((x, y) => (sizeOf(c.arm[y]) > sizeOf(c.arm[x]) ? y : x));
        march(t, from, target, Math.max(1, Math.ceil(sizeOf(c.arm[from]) / 2)), 1);
        return true;
      }
      const at = b || (W.bat[target] = { by: t, from: {}, d: W.day });
      for (const id of ready) { const old = attackOf(t, id); if (old && old !== target) callOff(old, `${t}@${id}`); at.from[`${t}@${id}`] = 1; }
      return true;
    }
    const marchDays = (t, from, to, d) => { let sp = 99; for (const k in d) sp = Math.min(sp, mightOf(t, k).sp); return Math.max(1, Math.round(clamp(farOff(from, to), 0.5, 3) * 14 / Math.max(2, sp * (sp > 5 ? 1 - 0.5 * dryness(country(t)) : 1)) / Math.max(0.3, 1 + mod(t, 'army_speed_factor') + (holder(to) === t ? stateMods(stateOf(to)).army_speed_factor_for_controller || 0 : mod(t, 'army_attack_speed_factor') + mod(holder(to), 'enemy_army_speed_factor')) + (sp > 5 ? mod(t, 'army_armor_speed_factor') : 0)))); };
    const marched = (t, o) => { const m = mod(t, 'org_loss_when_moving'); return m ? clamp(o * (1 - 0.1 * m), 0, 1) : o; };  // marching costs a tenth more or less of itself
    function march(t, from, to, n, take = 0) {
      const c = country(t), a = c.arm[from];
      if (!a) return 0;
      const { o, h } = a, d = split(t, from, n), far = farOff(from, to), side = sideOf(t), sea = ground && side.root[from] !== side.root[to] && !(nearTo.get(from) || NONE).includes(to);
      const days = take ? marchDays(t, from, to, d) + (sea ? 3 : 0) : sea ? Math.round(6 + far * 0.7) : Math.max(1, Math.round(1 + far * 1.2));
      if (!Object.keys(d).length) return 0;
      if (boundDay === W.day && bound) bound.set(to, (bound.get(to) || 0) + sizeOf({ d }));
      c.mov.push({ from, to, d, o: marched(t, o), h, at: W.day + days, ...(take ? { take: 1 } : {}) });
      return days;
    }
    function endBattle(target) { const b = W.bat[target]; if (!b) return; for (const x of attackersOf(target, b)) x.a.g = 0; delete W.bat[target]; }
    const concerns = (list) => list.some(x => x.t === tag);
    function fight(target, b) {
      const A = attackersOf(target, b).filter((x) => { const go = atWar(x.t, holder(target)) && x.a.o > (x.t === tag && !W.ai && !general() ? 0.05 : 0.2); if (!go) { delete b.from[`${x.t}@${x.id}`]; x.a.g = 0; } return go; });
      if (!A.length) { if (b.by === tag || b.us) note('battle', T('Saldırı durdu: {0}', plain(stateName(target)))); endBattle(target); return; }
      const lead = A[0].t, D = defendersOf(target, lead);
      if (concerns(D)) b.us = 1;
      if (!D.length) { win(target, b, A, D); return; }
      const x = exchange(A, D, target), dice = 0.7 + luck() * 0.6, back = 0.7 + luck() * 0.6;
      let dead = 0, fallen = 0;
      for (const { t, a } of D) { a.o = Math.max(0, a.o - x.orgD * dice); const lost = Math.min(a.h, x.strD * dice); a.h -= lost; dead += lose(t, a, lost); }
      for (const { t, a } of A) { a.o = Math.max(0, a.o - x.orgA * back); const lost = Math.min(a.h, x.strA * back); a.h -= lost; fallen += lose(t, a, lost); }
      if (warKnown) { loot(A, D, x.strD * dice); loot(D, A, x.strA * back); }
      // Who has no strength left is gone.
      const spent = (list) => list.filter(({ t, id, a }) => {
        if (a.h > 0.02) return true;
        if (t === tag) note('battle', T('Muharebede eridi: {0} tümen ({1})', sizeOf(a), plain(stateName(target))), { bad: 1 });
        delete b.from[`${t}@${id}`];
        dropStack(t, id);
        strike(t, a.d);
        return false;
      });
      const fit = spent(A), left = spent(D);
      if (!fit.length) { endBattle(target); return; }
      const foeA = A[0].t, foeD = D[0].t;
      for (const [list, foe] of [[A, foeD], [D, foeA]]) for (const { t, a } of list) { const n = Math.min(0.25, sizeOf(a) * 0.02); learnFrom(t, 0, n); if (t === tag) seasoned('land', 0.4 + n * 4, foe); }
      for (const { t } of A) country(t).sc += dead / 5000 / A.length;
      for (const { t } of D) country(t).sc += fallen / 5000 / D.length;
      const spirit = x.d.ogNow / x.d.og - x.orgD * dice;
      b.p = clamp(x.a.ogNow / x.a.og / Math.max(0.01, x.a.ogNow / x.a.og + spirit), 0, 1);
      if (spirit < 0.06 || left.every(y => y.a.h < 0.12)) win(target, b, fit, left);
    }
    // Weapons picked up where the enemy lost them, for those who know how.
    function loot(takers, losers, lost) {
      for (const { t } of takers) {
        const part = clamp((mod(t, 'equipment_capture') + mod(t, 'equipment_capture_factor')) / takers.length, 0, 1);
        if (!part) continue;
        for (const { t: from, a } of losers) for (const k in a.d) {
          if (t !== tag || lumped()) { country(t).pot = Math.min((country(t).pot || 0) + mightOf(from, k).cost * a.d[k] * lost * part, 40000); continue; }
          const need = needOf(k, country(from)).gear;
          for (const kind in need) { const model = newestModel(from, kind); if (gearOf(model)) putStock(country(tag), model, Math.floor(need[kind] * a.d[k] * lost * part)); }
        }
      }
    }
    // Men that a loss of strength costs; the weapons are lost with them.
    function lose(t, a, share) {
      let men = 0;
      for (const k in a.d) men += mightOf(t, k).mp * a.d[k] * share;
      country(t).dead += men;
      return men;
    }
    // The commanders of the front hear how a battle went.
    function heard(name, foe) {
      if (!calls.has(name)) return;
      const { gen } = country(tag);
      for (const id in gen) if (gen[id].k === 'land' && gen[id].at === foe) soon(name, thing('man', tag, id), tag);
    }
    function win(target, b, A, D) {
      const lead = A[0].t, ours = concerns(A), theirs = concerns(D);
      if (ours && D.length) heard('on_army_leader_won_combat', D[0].t);
      if (theirs) heard('on_army_leader_lost_combat', lead);
      delete W.bat[target];
      for (const { t, a } of D) giveWay(t, target, a);
      for (const { t, id, a } of A) {
        a.g = 0;
        const n = sizeOf(a), other = ((sideOf(t).hot.get(id) || {}).foes || NONE).some(x => x !== target && defendersOf(x, t).length), stay = n > 1 && other ? Math.max(1, Math.floor(n * 0.4)) : n > 3 ? Math.floor(n * 0.4) : 0;
        march(t, id, target, Math.max(1, n - stay), 1);
      }
      if (ours && D.length) note('battle', T('Muharebe kazanıldı: {0}', plain(stateName(target))), { good: 1 });
      if (theirs) note('battle', T('Muharebe kaybedildi: {0} ({1})', plain(stateName(target)), countryName(lead)), { bad: 1 });
    }
    // The beaten go to the next friendly state; where there is none they are lost.
    function giveWay(t, from, a) {
      const c = country(t), side = sideOf(t);
      let best = 0, top = -1;
      const near = ground ? nearTo.get(from) || NONE : heldBy(t).slice(0, 6);
      for (const id of near) {
        if (id === from || !side.with.has(holder(id))) continue;
        const v = (holder(id) === t ? 3 : 1) + Math.min(3, (c.arm[id] ? sizeOf(c.arm[id]) : 0) / 4) - (W.bat[id] ? 2 : 0);
        if (v > top) { top = v; best = id; }
      }
      if (!best && coastal(from) && heldBy(t).length && seaEdge(t, W.bat[from] ? W.bat[from].by : [...side.foes][0] || t, from) > 0) { best = chief(t); a.h *= 0.5; }
      for (const m of c.mov) if (m.from === from) m.from = best || m.from;
      if (best === from) best = 0;
      if (best) { dropStack(t, from); c.mov.push({ from, to: best, d: a.d, o: Math.min(a.o, 0.1), h: a.h * 0.93, at: W.day + Math.max(1, Math.round(2 / Math.max(0.3, 1 + mod(t, 'army_retreat_speed_factor')))) }); return; }
      const n = sizeOf(a);
      if (n >= POCKET && W.day - (c.trap || -999) > 120) { c.trap = W.day; tell({ k: 'pocket', a: t, id: from, n }); }
      dropStack(t, from);
      lose(t, a, a.h);
      strike(t, a.d);
      for (const x of side.foes) country(x).sc += n / side.foes.size;
      note(t === tag ? 'battle' : 'world', T('Kuşatılıp teslim oldu: {0}, {1} tümen ({2})', countryName(t), n, plain(stateName(from))), t === tag ? { bad: 1 } : {});
    }
    function arrivals() {
      for (const t of fighters()) {
        const c = W.c[t];
        for (let i = 0; i < c.mov.length; i++) {
          const m = c.mov[i];
          if (m.at > W.day) continue;
          c.mov.splice(i--, 1);
          const h = holder(m.to), before = () => (holder(m.from) === t || friends(t, holder(m.from)) ? m.from : chief(t)), back = before();
          if (h === t || friends(t, h)) { post(t, m.to, m.d, m.o, m.h, 0, m.m); continue; }
          if (!m.take || !atWar(t, h)) { if (back) post(t, back, m.d, m.o, m.h, 0, m.m); else strike(t, m.d); continue; }
          if (defendersOf(m.to, t).length) { if (back) { post(t, back, m.d, m.o, m.h, 0, m.m); if (t !== tag || general()) strikeAt(t, m.to, [back]); } else strike(t, m.d); continue; }
          capture(m.to, t);
          if (holder(m.to) === t || friends(t, holder(m.to))) post(t, m.to, m.d, m.o * 0.9, m.h, 0, m.m);
          else { const home = before(); if (home) post(t, home, m.d, m.o, m.h, 0, m.m); else strike(t, m.d); }  // the last state may have brought the peace
        }
      }
    }
    function took(id, t) {
      const fresh = holdersAt === moves, old = handed[id];
      worked = null; moves++;
      if (!fresh) { heldLists = swaps = null; return; }
      give(id, t); holdersAt = moves;
      if (swaps) swaps.add(old).add(t);
      if (!heldLists) return;
      // New lists, for somebody may be going through the old ones; in the order they would be made in.
      heldLists.set(old, (heldLists.get(old) || NONE).filter(x => x !== id));
      const list = (heldLists.get(t) || NONE).slice(), at = rankOf.get(id);
      let i = list.length;
      while (i > 0 && rankOf.get(list[i - 1]) > at) i--;
      list.splice(i, 0, id);
      heldLists.set(t, list);
    }
    function setHolder(id, t) {
      const s = stateOf(id);
      if (!s || (s.con || s.owner) === t) return false;
      const w = writeState(id);
      if (w.owner === t) delete w.con; else w.con = t;
      settleIn(w, id, t);
      took(id, t);
      if (warKnown) for (const [x] of [...postedAt(id)]) stepBack(x, id);
      return true;
    }
    // Who fights far from home takes land for the stronger friend that lives closer to it: no Japanese Champagne.
    function keeper(id, t, old) {
      const home = chief(t);
      if (!ground || !home) return t;
      let best = t, near = farOff(home, id) - 2;
      for (const x of sideOf(t).with) {
        if (x === t || !allied(x, t) || country(x).out || country(x).lord || !atWar(x, old) || factoriesOf(x).all <= factoriesOf(t).all) continue;
        const seat = chief(x), d = seat ? farOff(seat, id) : Infinity;
        if (d < near) { near = d; best = x; }
      }
      return best;
    }
    function capture(id, t) {
      const s = stateOf(id), old = holder(id), home = s.owner, owner = country(home);
      // A state that belongs to a friend goes back to them. What a subject takes is held by the country it belongs to.
      const lord = t !== tag && country(t).lord, to = s.owner !== t && !owner.out && (friends(t, s.owner) || owner.lord === t) ? s.owner : lord && !country(lord).out && atWar(lord, old) ? lord : t === tag ? t : keeper(id, t, old);
      if (!setHolder(id, to)) return;
      country(t).sc += worthOf(s) + (s.b.industrial_complex || 0) + (s.b.arms_factory || 0);
      delete W.bat[id];
      if (t === tag || old === tag || s.owner === tag) note('map', T('{0} alındı: {1}', plain(stateName(id)), countryName(t)), t === tag || to === tag ? { good: 1 } : { bad: 1 });
      onAction('on_state_control_changed', to, old, [id]);
      if (s.owner === to && owner.out && lostShare(to) < 0.4) { owner.out = 0; pacts++; note('world', T('Yeniden savaşta: {0}', countryName(to))); onAction('on_uncapitulation', to); }
      for (const x of new Set([old, s.owner])) if (x !== to && !country(x).out && country(x).wars.length && beaten(x)) capitulate(x, t);
      if (owner.cap === id && isGreat(home) && !owner.out && stateOf(id).owner === home && holder(id) === to && (to === home || old === home)) tell({ k: to === home ? 'freed' : 'capital', a: home, b: to === home ? old : to, id });
    }

    /* giving up */
    // How much of itself a country has lost. Lands far from home, such as colonies, keep nobody in a war whose own country is gone.
    function lostShare(t) {
      let total = 0, lost = 0, far = 0, farLost = 0;
      for (const id of ownedBy(t)) {
        const s = stateOf(id), w = worthOf(s), h = holder(id), gone = h !== t && !friends(t, h);
        if (s.cores.includes(t)) { total += w; if (gone) lost += w; } else { far += w; if (gone) farLost += w; }
      }
      const k = total ? 0.15 : 1;
      total += far * k; lost += farLost * k;
      return total ? lost / total : 1;
    }
    // Four fifths of the victory points, less where the people do not stand behind the war.
    const limitOf = (t) => (mod(t, 'forced_surrender_limit') > 0 ? clamp(mod(t, 'forced_surrender_limit'), 0.01, 1) : clamp(0.8 - Math.max(0, 0.5 - warSupport(t)) * 0.6 + mod(t, 'surrender_limit') - 0.12 * country(t).hit, 0.1, Math.max(0.1, 1 + mod(t, 'max_surrender_limit_offset'))));
    // In a civil war nobody gives up while an army still stands at the front.
    const holdsOut = (t) => { const r = rivalOf(t); return Boolean(r && ground) && Object.keys(country(t).arm).some(id => (nearTo.get(Number(id)) || NONE).some(n => holder(n) === r)); };
    // Nobody fights on from the last corner of the land.
    const cornered = (t, lost) => lost > 0.8 && heldBy(t).length < ownedBy(t).length * 0.1;
    function beaten(t) { const lost = lostShare(t); return !heldBy(t).length || lost >= (holdsOut(t) ? 0.95 : limitOf(t)) || cornered(t, lost); }
    function capitulate(t, by) {
      const c = country(t), rival = rivalOf(t);
      if (c.out) return;
      if (rival && !country(rival).out && heldBy(rival).length) { reunite(rival, t); return; }
      onAction('on_capitulation_immediate', t, by);
      if (isGreat(t) || peoplesOf(t) > 12e6) tell({ k: 'fall', a: t, b: strongest(c.wars.filter(x => !country(x).out)) || by, id: chief(t), n: W.day - Math.min(...c.wars.map(x => begun(t, x)), W.day), dead: Math.round(c.dead) });
      guestsLeave(t);
      c.out = 1; c.fell = W.day; pacts++;
      if (t === tag) c.div = {};
      for (const id of Object.keys(c.arm)) dropStack(t, id);
      c.mov = [];
      for (const id of Object.keys(W.bat)) if (holder(Number(id)) === t) delete W.bat[id];
      // Whoever stands at the border takes what lies behind it. Lands that no enemy can walk to go to
      // an ally who fights on, or to whoever else is at war with the same enemy.
      const mine = new Set(heldBy(t)), taken = new Map();
      if (ground) {
        const line = [];
        for (const id of mine) { const near = (nearTo.get(id) || NONE).map(holder).find(x => x !== t && atWar(x, t)); if (near) { taken.set(id, near); line.push(id); } }
        for (let i = 0; i < line.length; i++) for (const n of nearTo.get(line[i]) || NONE) if (mine.has(n) && !taken.has(n)) { taken.set(n, taken.get(line[i])); line.push(n); }
      }
      const beside = ground ? Object.keys(W.c).filter(x => x !== t && x !== tag && !W.c[x].out && !atWar(x, t) && W.c[x].wars.some(w => c.wars.includes(w)) && heldBy(x).length) : NONE;
      const kin = beside.filter(x => allied(t, x)), victor = strongest(c.wars.filter(w => !country(w).out && (w === by || allied(w, by)))) || by;
      // The strongest friend on this side of the world; a far one only where the victor is as far away.
      const heirOf = (id) => {
        const close = (x) => !abroad(chief(x), id);
        return strongest(kin.filter(close)) || strongest(beside.filter(close)) || (close(victor) ? victor : strongest(kin) || strongest(beside) || victor);
      };
      // Where an ally's troops stand, the ally holds on; nobody else's stay behind.
      for (const id of mine) {
        const next = taken.get(id) || heirOf(id), guests = postedAt(id).filter(([x]) => x !== next && atWar(x, next)).sort((a, b) => sizeOf(b[1]) - sizeOf(a[1]) || (a[0] < b[0] ? -1 : 1));
        setHolder(id, guests.length ? guests[0][0] : next);
      }
      country(by).sc += 10;
      note('war', T('Teslim oldu: {0}', countryName(t)), t === tag ? { bad: 1 } : allied(t, tag) ? { bad: 1 } : atWar(t, tag) ? { good: 1 } : {});
      if (t === tag) stops.push({ kind: 'warn', text: T('Ülken teslim oldu.') });
      onAction('on_capitulation', t, by);
      maybePeace(t, by);
      heed();
    }
    /* civil war: a part of the country breaks away under a tag of its own, and whoever wins has the whole */
    function breakAway(t, v, c) {
      const old = country(t), lands = [...ownedBy(t)], side = groupOf(get(v, 'ideology', '')) || ideologies.find(g => g !== old.gov) || old.gov;
      const size = clamp(valueOf(number(get(v, 'size', '0.5')), c) || 0, 0, 1), cap = old.cap && lands.includes(old.cap) ? old.cap : lands[0];
      if (!statesKnown || lands.length < 2) { problem(T('İç savaş için en az iki eyalet gerekir: {0}', countryName(t))); return; }
      const weight = (id) => { const s = stateOf(id); return 1 + worthOf(s) + (s.b.industrial_complex || 0) + (s.b.arms_factory || 0) + (s.b.dockyard || 0); };
      // Its lands lie together, as far from the capital as they can, unless the script says which they are.
      const walk = (from, not) => { const seen = new Set([from]); for (const id of seen) for (const n of (ground && nearTo.get(id)) || NONE) if (n !== not && lands.includes(n)) seen.add(n); return [...seen]; };
      const listed = get(v, 'states'), asked = Number(get(v, 'capital', '0')), fits = find(v, 'states_filter') ? conditions(get(v, 'states_filter')) : null;
      const from = lands.includes(asked) ? asked : walk(cap).pop();
      let gone = isList(listed) ? words(listed).map(Number).filter(id => lands.includes(id)) : [];
      if (!gone.length) {
        const order = [...new Set([...walk(from === cap ? lands.find(id => id !== cap) : from, cap), ...lands])].filter(id => (id !== cap || id === asked) && (!fits || fits(into(c, id)) !== false)), need = size * lands.reduce((n, id) => n + weight(id), 0);
        let sum = 0;
        for (const id of order) { if (gone.length && sum + weight(id) / 2 > need) break; gone.push(id); sum += weight(id); }
      }
      if (gone.length >= lands.length) gone = gone.filter(id => id !== cap);
      let r = '';
      for (let n = 1; !r && n < 100; n++) { const x = `D${String(n).padStart(2, '0')}`; if (!nations.has(x) && !peek(x)) r = x; }
      if (!r || !gone.length) return;
      enroll(r, t);
      if (warKnown) raise(t);
      const wing = warKnown ? wingOf(t) : null, navy = warKnown ? navyOf(t) : null;
      const x = W.c[r] = { ...blank(r), was: t, born: 1, gov: side, st: 0.5, ws: Math.max(0.5, old.ws), pop: { ...old.pop, [side]: Math.max(60, old.pop[side] || 0) }, tech: { ...old.tech }, tpl: JSON.parse(JSON.stringify(old.tpl)), xp: [...old.xp], leads: old.leads[side] ? { [side]: old.leads[side] } : {}, ideas: {}, on: Math.max(1, W.day), taught: 1, at0: W.day };
      for (const id in old.ideas) if ((ideaOf(id) || {}).law) x.ideas[id] = old.ideas[id];
      const even = (pop, keep) => { const rest = Object.keys(pop).filter(g => g !== keep), sum = rest.reduce((n, g) => n + pop[g], 0), left = 100 - (pop[keep] || 0); for (const g of rest) pop[g] = sum ? round2(pop[g] * left / sum) : 0; };
      even(x.pop, side);
      if (side !== old.gov) { old.pop[side] = 0; even(old.pop, side); if (!Object.values(old.pop).some(n => n > 0)) old.pop[old.gov] = 100; }
      const ruler = groupOf(get(v, 'ruling_party', ''));
      if (ruler && ruler !== side) setRuler(t, ruler);
      for (const k in x.tpl) if (x.tpl[k].by) delete x.tpl[k];  // volunteers stay with the government they came to
      x.mp = Math.round(Math.max(0, old.mp) * size); old.mp -= x.mp;
      for (const id of gone) { const s = writeState(id); if (!s.cores.includes(r)) s.cores.push(r); giveState(id, r); }
      x.cap = gone.includes(asked) ? asked : gone.reduce((a, b) => (weight(b) > weight(a) ? b : a));
      if (warKnown) {
        // Of every army the same share goes over; so do planes, and ships.
        let owed = 0;
        Object.keys(old.arm).forEach((id, i) => {
          owed += ownSize(t, old.arm[id]) * size;
          const some = Math.floor(owed + 0.5), d = split(t, id, some, true);
          owed -= some;
          if (t === tag) for (const k in d) if (!(old.div[k] = Math.max(0, (old.div[k] || 0) - d[k]))) delete old.div[k];
          post(r, gone[i % gone.length], d, 0.8, 1);
        });
        if (t === tag) for (const id of Object.keys(old.stock)) { const g = gearOf(id); if (g && (g.kind === 'nav' || isPlane(g.base || id))) takeStock(old, id, Math.floor(old.stock[id] * size)); }
        if (t !== tag || old.wing) old.wing = (t === tag ? old.wing : wing).map(n => round2(n * (1 - size)));
        if (t !== tag || old.navy) old.navy = (t === tag ? old.navy : navy).map(n => round2(n * (1 - size)));
        fewer();
        x.wing = wing.map(n => round2(n * size)); x.navy = navy.map(n => round2(n * size));
        old.at0 = W.day;
      }
      war(t, r, true);
      x.agg[t] = 1;
      touch(t); touch(r);
      note(near(t) ? 'war' : 'world', T('İç savaş: {0} - {1}', countryName(t), countryName(r)), t === tag ? { bad: 1 } : {});
      if (isGreat(t) || peoplesOf(t) > 5e6) tell({ k: 'civil', a: t, b: r, id: x.cap });
      if (warKnown) { goHome(); if (t === tag) muster(); }
      heed();
    }
    function reunite(winner, loser) {
      const a = country(winner), b = country(loser), took = countryName(winner), rebel = a.was === loser ? winner : loser;
      guestsLeave(loser); guestsLeave(winner);
      if (peoplesOf(winner) + peoplesOf(loser) > 5e6) tell({ k: 'whole', a: rebel === winner && loser !== tag ? loser : winner, title: T('İç savaş bitti: {0}', took), id: chief(winner) });
      note(near(winner) || near(loser) ? 'war' : 'world', T('İç savaş bitti, kazanan: {0}', took), winner === tag ? { good: 1 } : loser === tag ? { bad: 1 } : {});
      onAction('on_civil_war_end_before_annexation', winner, loser);
      if (rebel === winner && loser !== tag) {  // the winners go on as the country itself
        for (const id of Object.keys(b.arm)) dropStack(loser, id);
        b.mov = []; b.out = 0;
        peace(winner, loser);
        const army = Object.entries(a.arm).map(([id, s]) => [Number(id), s]), lands = [...ownedBy(winner)], held = heldBy(winner).filter(id => stateOf(id).owner === loser), { gov, pop, leads: heads, wing, navy, ideas: held2 } = a;
        for (const [id] of army) dropStack(winner, id);
        for (const id of lands) giveState(id, loser);
        for (const id of held) setHolder(id, loser);
        setRuler(loser, gov);
        const own = (x) => (x ? JSON.parse(JSON.stringify(x)) : x);  // a list that both kept would count the losses of one for the other
        Object.assign(b, { pop: { ...pop }, leads: { ...b.leads, ...own(heads) }, wing: own(wing), navy: own(navy), on: Math.max(1, W.day) });
        for (const id in held2) if (!(id in b.ideas) && (ideaOf(id) || {}).law) b.ideas[id] = held2[id];
        for (const [id, s] of army) post(loser, holder(id) === loser ? id : chief(loser), s.d, s.o, s.h, s.g);
        touch(loser);
        vanish(winner, loser, '');
      } else annex(winner, loser);
      for (const id in W.s) if (W.s[id].cores.includes(rebel) && (peek(rebel) || {}).gone) W.s[id].cores = W.s[id].cores.filter(x => x !== rebel);
      onAction('on_civil_war_end', rebel === winner && loser !== tag ? loser : winner, rebel === winner && loser !== tag ? winner : loser);
      goHome();
      looseEnds();
      heed();
    }
    // A war is over when a whole side has given up.
    function maybePeace(t, by) {
      if (W.deal || !country(t).out || !atWar(t, by)) return;  // a script or another table has settled it, or it has to wait
      const losers = [t, ...Object.keys(W.c).filter(x => x !== t && W.c[x].wars.length && atWar(x, by) && allied(x, t) && heldOrOwned(x))];
      if (!losers.every(x => country(x).out)) return;
      const winners = [...new Set(losers.flatMap(x => country(x).wars))].filter(x => !losers.includes(x) && !country(x).out && heldBy(x).length);
      conference(winners.length ? winners : [by], losers);
    }
    // Who has given up cannot end a war alone: whenever a war ends, look whether anybody still fights for them.
    let tying = false;
    function looseEnds() {
      if (!warKnown || tying) return;
      tying = true;
      for (let again = true, n = 0; again && n < 20; n++) {
        again = false;
        for (const t of Object.keys(W.c)) {
          const c = W.c[t];
          if (!c.out || c.gone) continue;
          for (const w of [...c.wars]) {
            if (!c.out || !atWar(t, w)) continue;
            const was = pacts;
            if (country(w).out) peace(t, w); else maybePeace(t, w);
            if (pacts !== was) again = true;
          }
          if (c.out && !c.wars.length) { c.out = 0; pacts++; again = true; }
        }
      }
      tying = false;
      heed();
    }
    const heldOrOwned = (t) => heldBy(t).length > 0 || ownedBy(t).length > 0;

    /* the peace: everybody who won has points, and states, puppets and governments have a price */
    /* What the mod says about it (common/peace_conference): ROOT is who acts, FROM who gets it, FROM.FROM who lost,
       FROM.FROM.FROM the state. Prices are multiplied, the wishes of the computer add up. */
    const peaceRules = (list, part) => Object.values(list || NOTHING).map((body) => {
      const ast = parse(body), kinds = get(ast, 'peace_action_type', []), n = find(ast, part);
      return { kinds: isList(kinds) ? words(kinds) : [kinds], on: conditions(get(ast, 'enable', [])), n: weight(n ? n.v : undefined, part === 'ai_desire' ? 0 : 1) };
    });
    const priceRules = peaceRules(play.peacePrices, 'cost_multiplier'), wishRules = peaceRules(play.peaceWishes, 'ai_desire');
    const inPeace = (rules, kind, t, x, id) => { if (!rules.length) return NONE; const c = new Ctx(t, t, t, null, [x, id]); return rules.filter(r => r.kinds.includes(kind) && r.on(c) === true).map(r => Number(r.n(c)) || 0); };
    const priceFor = (kind, t, x, id) => inPeace(priceRules, kind, t, x, id).reduce((n, by) => n * Math.max(0, by), 1);
    const wishIn = (kind, t, x, id = ownedBy(x)[0]) => inPeace(wishRules, kind, t, x, id).reduce((n, by) => n + by, 0);
    // The price of a state is that of taking it; to make what is left of a country a puppet or to change its government costs a part of its worth.
    const SHARE = { puppet: 0.5, force_government: 0.25 };
    const stateCost = (id, t) => Math.max(1, Math.round(stateWorth(id, t) * priceFor('take_states', t, stateOf(id).owner, id)));
    const restCost = (kind, x, t, but) => Math.round(SHARE[kind] * ownedBy(x).reduce((n, id) => n + (but && but.has(id) ? 0 : stateWorth(id, t) * priceFor(kind, t, x, id)), 0));
    const stateWorth = (id, t) => { const s = stateOf(id), full = worthOf(s) + 2 * ((s.b.industrial_complex || 0) + (s.b.arms_factory || 0) + (s.b.dockyard || 0)) + (s.mp || 0) / 2e6; return Math.max(1, Math.round(full * (s.cores.includes(t) ? 0.25 : (s.clm || NONE).includes(t) ? 0.5 : 1))); };
    const wholePrice = (t, by) => ownedBy(t).reduce((n, id) => n + (by ? stateCost(id, by) : stateWorth(id, by)), 0);
    function conference(winners, losers) {
      const sum = winners.reduce((n, t) => n + country(t).sc + 1, 0), pot = losers.reduce((n, t) => n + wholePrice(t, ''), 0);
      const deal = { w: winners.map(t => [t, Math.max(2, Math.round(pot * (country(t).sc + 1) / sum))]), l: losers, d: W.day };
      for (const w of deal.w) {
        const { lord } = country(w[0]), over = lord && deal.w.find(x => x[0] === lord), n = over ? Math.floor(w[1] * clamp(mod(w[0], 'peace_score_ratio_transferred_to_overlord'), 0, 1)) : 0;
        if (n > 0) { w[1] -= n; over[1] += n; }
      }
      for (const t of winners) for (const x of losers) soon('on_before_peace_conference_start', t, x);
      heed();
      for (const t of winners) for (const x of losers) soon('on_peaceconference_started', t, x);
      heed();
      if (!W.ai && winners.includes(tag)) { W.deal = deal; stops.push({ kind: 'peace' }); note('war', T('Barış masası kuruldu')); return; }
      settle(deal, {});
    }
    // terms: { TAG: { take: [states], puppet, gov } } of the played country; the others decide for themselves.
    let settling = false;
    function settle(deal, terms) {
      W.deal = null;
      const big = deal.l.filter(x => isGreat(x) || peoplesOf(x) > 25e6), before = new Map(big.map(x => [x, ownedBy(x).length])), names = big.map(countryName);
      settling = true;
      const left = new Map(deal.w), given = new Set(), changed = new Set(), puppets = new Map(), whole = new Map(deal.l.map(x => [x, wholePrice(x, '')]));
      const grab = (t, id, x) => { const p = stateCost(id, t); if (given.has(id) || left.get(t) < p) return false; left.set(t, left.get(t) - p); given.add(id); hand(id, t); if (x) x.n++; return true; };
      // Who holds the most of a country: only they make it a puppet. With nobody in it, whoever comes first.
      const host = new Map(deal.l.map((x) => { const sum = {}; for (const id of ownedBy(x)) { const t = holder(id); if (left.has(t)) sum[t] = (sum[t] || 0) + 1 + worthOf(stateOf(id)); } return [x, Object.keys(sum).reduce((a, b) => (!a || sum[b] > sum[a] ? b : a), '')]; }));
      const turns = [...deal.w].sort((a, b) => (b[0] === tag) - (a[0] === tag) || b[1] - a[1]).map(x => x[0]);
      for (const t of turns) {
        const own = t === tag && !W.ai ? terms : null, kind = natureOf(t);
        for (const x of deal.l) {
          if (own) {
            const want = own[x] || {};
            for (const id of want.take || NONE) if ((stateOf(id) || {}).owner === x) grab(t, id);
            const rest = ownedBy(x).length > 0, yoke = rest && want.puppet ? restCost('puppet', x, t) : 0, rule = rest && want.gov ? restCost('force_government', x, t) : 0;
            if (rest && want.puppet && left.get(t) >= yoke) { left.set(t, left.get(t) - yoke); puppets.set(x, t); }
            else if (rest && want.gov && left.get(t) >= rule) { left.set(t, left.get(t) - rule); changed.add(x); setRuler(x, country(t).gov); soon('on_force_government', x, t); }
            continue;
          }
          const lands = ownedBy(x).filter(id => holder(id) === t || stateOf(id).cores.includes(t) || (stateOf(id).clm || NONE).includes(t));
          for (const id of lands.filter(id => stateOf(id).cores.includes(t))) grab(t, id);
          // What the mod makes the computer wish for goes before its usual ways.
          const wish = { take: wishIn('take_states', t, x), puppet: wishIn('puppet', t, x), gov: wishIn('force_government', t, x) };
          const lord = country(t).lord || t;  // a dependency wins for its overlord
          const subject = () => {
            const price = ownedBy(x).length ? restCost('puppet', x, t) : 0;
            if (price && !puppets.has(x) && !changed.has(x) && (host.get(x) || t) === t && left.get(t) >= price && ownedBy(lord).length >= ownedBy(x).length && lord !== x) { left.set(t, left.get(t) - price); puppets.set(x, lord); }
          };
          if ((kind === 'd' && wish.gov >= 0 && wish.take <= 0 && wish.puppet <= 0) || (wish.gov > 0 && wish.gov > Math.max(wish.take, wish.puppet))) {
            if (!changed.has(x) && !puppets.has(x) && country(x).gov !== country(t).gov) { changed.add(x); setRuler(x, country(t).gov); soon('on_force_government', x, t); }
            if (wish.take <= 0 && wish.puppet <= 0) continue;
          }
          if (wish.puppet > 0 && wish.puppet > wish.take) subject();
          if (puppets.has(x) && wish.puppet > wish.take) continue;
          const near = new Set(ground ? ownedBy(t).flatMap(id => nearTo.get(id) || NONE) : lands);
          const eager = kind === 'f' || wish.take > 0;
          if (wish.take >= 0) for (const id of lands.filter(id => near.has(id) || (stateOf(id).clm || NONE).includes(t) || eager).sort((a, b) => near.has(b) - near.has(a) || stateCost(b, t) - stateCost(a, t))) {
            if ((kind === 'n' && !eager && !near.has(id)) || wishIn('take_states', t, x, id) < 0) continue;
            grab(t, id);
          }
          if (wish.puppet > 0 || (kind !== 'n' && wish.puppet === 0)) subject();
        }
      }
      // What is left of a country that is occupied to the last state does not stand on its own.
      if (W.ai || !left.has(tag)) for (const x of deal.l) {
        const rest = ownedBy(x), t = rest.length ? holder(rest[0]) : '', by = left.has(t) ? country(t).lord || t : '';
        if (by && by !== x && !puppets.has(x) && !changed.has(x) && natureOf(t) === 'f' && rest.every(id => holder(id) !== x && left.has(holder(id))) && wholePrice(x, '') < whole.get(x) * 0.5) puppets.set(x, by);
      }
      for (const x of deal.l) for (const t of [...country(x).wars]) if (left.has(t) || country(t).out) peace(x, t);
      for (const x of deal.l) {
        const c = country(x);
        if (c.out && ownedBy(x).length) soon('on_uncapitulation', x, x);
        c.out = 0;
        if (!ownedBy(x).length) { vanish(x, turns[0], T('Haritadan silindi: {0}', countryName(x))); continue; }
        if (puppets.has(x)) { leave(x); const t = puppets.get(x); subdue(x, t, 'autonomy_puppet'); note('map', T('{0}, {1} ülkesinin kuklası oldu', countryName(x), countryName(t))); soon('on_puppet', x, t); }
        c.pot = 0; c.on = x === tag ? c.on : 1;
      }
      for (const t of turns) { country(t).sc = 0; }
      for (const x of deal.l) { country(x).sc = 0; note('war', T('Barış yapıldı: {0}', countryName(x))); for (const t of turns) soon('on_peaceconference_ended', t, x); }
      goHome();
      frontiers.clear();
      settling = false;
      if (big.length) tell({ k: 'peace', a: big[0], b: strongest(turns), names: names.join(', '), by: [...turns].sort((x, y) => factoriesOf(y).all - factoriesOf(x).all).slice(0, 3).map(countryName).join(', '), n: big.reduce((n, x) => n + before.get(x) - ownedBy(x).length, 0), lord: country(big[0]).lord || '' });
      looseEnds();
      heed();
    }
    function hand(id, t) { const s = writeState(id); if (!s) return; if (holder(id) !== t) { soon('on_state_control_changed', t, holder(id), [id]); settleIn(s, id, t); } sameHeads(s, t); s.owner = t; delete s.con; owned = null; took(id, t); }
    function vanish(t, by, said) {
      const c = country(t), subject = Boolean(by) && c.lord === by;
      guestsLeave(t);
      for (const w of [...c.wars]) peace(t, w);
      leave(t);
      for (const x in W.c) if (W.c[x].lord === t) setLord(x, '');
      Object.assign(c, { gone: 1, born: 0, lord: '', arm: {}, mov: [], out: 0 });
      touch(t);
      W.mail = W.mail.filter(m => m.from !== t);
      posted = null; pacts++;
      if (said) note(near(t) || near(by) ? 'map' : 'world', said);
      if (subject) soon('on_subject_annexed', t, by);
      soon('on_annex', by, t);
      if (!settling) heed();
      if (t === tag) { W.over = W.day; stops.push({ kind: 'over' }); }
    }
    // Troops go home from where neither they nor an ally hold the ground.
    function stepBack(t, id) {
      const h = holder(id);
      if (h === t || (allied(t, h) && !atWar(t, h))) return;
      const { d, o, h: full } = W.c[t].arm[id], to = chief(t);
      dropStack(t, id);
      if (to) post(t, to, d, o, full); else strike(t, d);
    }
    // After a peace nobody stays in a foreign country.
    function goHome() {
      const kept = (by, t) => { const c = country(t); return Boolean(c.out) && c.wars.some(w => atWar(by, w)); };  // held for a country that has given up, against the same enemy
      for (const id in W.s) { const s = W.s[id]; if (s.con && s.con !== s.owner && !atWar(s.con, s.owner) && !friends(s.con, s.owner) && !kept(s.con, s.owner)) setHolder(Number(id), s.owner); }
      for (const t in W.c) {
        const c = W.c[t];
        for (const id of Object.keys(c.arm)) stepBack(t, Number(id));
        if (t === tag || c.wars.length || !c.mov.length) continue;
        for (const m of c.mov.splice(0)) { const to = holder(m.from) === t ? m.from : chief(t); if (to) post(t, to, m.d, m.o, m.h); }  // nobody marches on in peace
      }
      for (const id of Object.keys(W.bat)) if (!atWar(W.bat[id].by, holder(Number(id)))) delete W.bat[id];
    }

    /* a day of war */
    let warring = null, warMoves = -1, warPacts = -1;
    function fighters() {
      if (warMoves !== moves || warPacts !== pacts || !warring) { warMoves = moves; warPacts = pacts; warring = Object.keys(W.c).filter(t => W.c[t].wars.length && !W.c[t].out && heldBy(t).length); if (!warring.includes(tag) && country(tag).mov.length) warring.push(tag); }
      return warring;
    }
    const general = () => !W.hand;
    const raids = new Map(), NO_RAIDS = { list: [] };
    function warDay() {
      if (!warKnown) return;
      if (W.day % 30 === 0) { rebuild(); if (W.day >= ATOM_FROM || W.mile.atoms) atomDay(); }
      const on = fighters();
      if (!on.length || (W.calm && !W.woke)) return;  // in the laboratory the wars of the first day stand still until another one begins
      for (const t of on) if (t !== tag && !W.c[t].on) raise(t);
      crowd = null;
      if (W.day % 3 === 1 && ground) seaWar();
      settled = false;
      if (checked !== W.day) muster();
      still = true; arrivals(); still = false;
      for (const id of Object.keys(W.bat)) if (W.bat[id]) fight(Number(id), W.bat[id]);
      // Where there is fighting, and who attacks from where: country -> the states it attacks from, and the battles.
      const busy = new Set();
      raids.clear();
      for (const id in W.bat) {
        busy.add(Number(id));
        for (const k in W.bat[id].from) { const t = k.slice(0, 3), r = raids.get(t) || raids.set(t, { at: new Set(), list: [] }).get(t), at = Number(k.slice(4)); r.at.add(at); r.list.push(id, k, at); }
      }
      const now = fighters();
      for (let i = 0; i < now.length; i++) {
        const t = now[i], c = W.c[t];
        if (!c.wars.length) continue;
        recover(t, c, busy, i);
        const look = (W.day + i) % 3 === 0;
        if (t !== tag) fuelDay(t, c, !c.fu || (W.day + i) % 9 === 0);
        const turn = (W.day + i) % 6;
        if (turn === 3) airWar(t, c, sideOf(t));
        else if (turn === 0) { const side = sideOf(t); flyOut(t, c, side); if (ground) sailOut(t, c, side); }
        if (look) { if (t !== tag || W.ai || general()) command(t, c); }
        if ((W.day + i) % 7 === 0 && (t !== tag || lumped())) grow(t, c);
      }
      if (W.day % 30 === 0) { tired(); if (docs.size) for (const t of now) if (t !== tag) planDoctrines(t); }
      if (W.day % 7 === 0 && general() && country(tag).wars.length) assignCommanders();
      crowd = null;
    }
    // The played country is counted like the others where its production is not simulated.
    const lumped = () => !gear.size || Boolean(options.unarmed);
    const dailyArms = (t) => factoriesOf(t).mil * LINE_SPEED.mil * Math.max(0.1, 1 + mod(t, 'industrial_capacity_factory')) * 0.6 * (1 - country(t).hurt);
    const menOf = (t) => { const c = country(t), used = () => { let n = 0; for (const id in c.arm) for (const k in c.arm[id].d) n += mightOf(t, k).mp * c.arm[id].d[k]; return n; }; return t === tag ? manpower(tag) : Math.max(0, peopleOf(t) * Math.max(mod(t, 'conscription'), 0.05) * (full ? Math.max(0.1, 1 + mod(t, 'conscription_factor')) : 1) + (full ? c.mp : 0) - used() - c.dead); };
    // What the land and whoever holds it add to the wear of foreign troops, and heat to that of all.
    const used = (n) => (n ? 0.5 * clamp(n, -1, 1) : 0);  // troops that get used to a climate sooner suffer less of it
    function wearIn(id, t) {
      const h = holder(id), m = modifiersOf(t), s = stateOf(id), here = stateMods(s), hot = /desert|jungle/.test(terrainOf(id)) ? (m.heat_attrition || 0) + (m.heat_attrition_factor || 0) - used(m.acclimatization_hot_climate_gain_factor) : 0;
      return hot + (h === t ? here.attrition_for_controller || 0 : atWar(h, t) ? mod(h, 'enemy_attrition') + (here.enemy_attrition || 0) : 0);
    }
    function recover(t, c, busy, i) {
      const alone = t !== tag || lumped(), own = modifiersOf(t), better = Math.max(0.1, 1 + (own.army_morale_factor || 0) + (own.army_org_regain || 0)), place = loud ? (id) => Math.max(0, 1 + (stateMods(stateOf(id)).local_org_regain || 0)) : () => 1, calm = own.army_morale || 0, wear = Math.max(0, 1 + (own.attrition || 0) + (own.unit_upkeep_attrition_factor || 0) + (own.truck_attrition_factor || 0) * 0.3 + (isWinter() ? (own.winter_attrition || 0) + (own.winter_attrition_factor || 0) - used(own.acclimatization_cold_climate_gain_factor) : 0)), refit = W.day % 3 === 0, look = (W.day + i) % 3 === 0;
      const grace = 72 / Math.max(24, 72 + (own.no_supply_grace || 0));  // hours that troops hold out without supply; three days are usual
      if (alone) c.pot = Math.min((c.pot || 0) + dailyArms(t), 40000);
      const out = raids.get(t);
      let men = -1;
      for (const id in c.arm) {
        const a = c.arm[id], no = Number(id);
        if (look) a.f = undefined;
        const food = foodOf(t, no, a), at = busy.has(no) || (out !== undefined && out.at.has(no));
        if (food < 0.6) a.h = Math.max(0.05, a.h - (0.6 - food) * 0.006 * grace * (wear + wearIn(no, t)));  // hunger
        if (at) continue;
        a.g = Math.min(30, a.g + 1);
        if (a.o < 1) { let mo = 0, n = 0; for (const k in a.d) { mo += mightOf(t, k).mo * a.d[k]; n += a.d[k]; } a.o = Math.min(food < 0.5 ? Math.max(a.o, 0.5) : 1, a.o + 0.4 * Math.max(0, mo / n + calm) * better * place(no) * food); }
        if (a.h >= 0.995 || !refit || food < 0.3) continue;
        if (men < 0) men = menOf(t);
        const want = Math.min(0.06, 1 - a.h);
        let cost = 0, mp = 0;
        for (const k in a.d) { const m = mightOf(t, k); cost += m.cost * a.d[k]; mp += m.mp * a.d[k]; }
        let share = Math.min(1, men / Math.max(1, mp * want));
        if (alone) { share = Math.min(share, c.pot / (cost * want)); c.pot -= cost * want * share; }
        else {
          const need = {};
          for (const k in a.d) { const x = needOf(k, c); for (const g in x.gear) need[g] = (need[g] || 0) + x.gear[g] * a.d[k] * want; }
          for (const g in need) share = Math.min(share, inStock(c, g) / need[g]);
          if (share > 0.02) for (const g in need) takeStock(c, g, Math.ceil(need[g] * share));
        }
        if (share <= 0.02) continue;
        a.h = Math.min(1, a.h + want * share);
        men -= mp * want * share;
        if (t === tag) c.mp -= Math.round(mp * want * share);
      }
      // What is left of worn-out divisions is put together.
      if (W.day % 10 === 0) for (const id in c.arm) {
        const a = c.arm[id], n = sizeOf(a);
        if (a.h > 0.4 || n < 2 || busy.has(Number(id))) continue;
        const stays = Math.max(1, Math.ceil(n * a.h / 0.7)), h = Math.min(1, a.h * n / stays), gone = split(t, id, n - stays);
        if (c.arm[id]) c.arm[id].h = h;
        strike(t, gone);
      }
    }
    // New divisions from what the factories have made beyond the losses.
    const TRAINING = 60;  // days until the first of them are ready, as the player has to wait for theirs
    function grow(t, c) {
      if (t !== tag && W.day - c.on < TRAINING) return;
      let sum = 0, n = 0;
      for (const id in c.arm) { const k = sizeOf(c.arm[id]); sum += c.arm[id].h * k; n += k; }
      if (n && sum / n < 0.85) return;
      const name = usualTemplate(t), m = mightOf(t, name), most = full ? 5 + Math.floor(factoriesOf(t).mil / 25) : 5, some = Math.min(Math.round(most * Math.min(2, wishFor(t))), Math.floor((c.pot || 0) / m.cost), Math.floor(menOf(t) / m.mp)), home = chief(t);
      if (some < 1 || !home || n >= MOST_WISHED) return;
      c.pot -= some * m.cost;
      post(t, home, { [name]: some }, 0.4, 1);
      if (t === tag) { c.mp -= some * m.mp; c.div[name] = (c.div[name] || 0) + some; }
    }

    // A month of new planes and ships for a country whose production is not simulated.
    function moreForces(t, c) {
      const f = factoriesOf(t), planes = f.mil * 30 * PLANES_MADE * (1 - c.hurt), ships = f.nav * 30 * SHIPS_MADE;
      c.wing = wingOf(t).map((n, i) => round2(n + planes * PLANE_SPLIT[i]));
      c.navy = navyOf(t).map((n, i) => round2(n + ships * SHIP_SPLIT[i]));
      if (t === tag) fewer();
    }
    // Whoever has been to war builds the army up again in peace, up to what it would have without one.
    function rebuild() {
      for (const t in W.c) {
        const c = W.c[t];
        if (c.gone) continue;
        if (t === tag ? lumped() && (c.wing || c.navy || c.wars.length) : c.on) moreForces(t, c);
        if (c.wars.length) continue;
        c.hurt = c.sunk = 0; c.goal = -1; c.fly = {}; c.sea = {};
        if (t === tag) c.wish = {};
        if (t === tag || !c.on) continue;
        c.fu = null;
        let n = 0;
        for (const id in c.arm) { const a = c.arm[id]; a.o = 1; a.h = Math.min(1, a.h + 0.1); n += sizeOf(a); }
        const home = chief(t), name = usualTemplate(t), m = mightOf(t, name), first = startArmy(t) ?? guess(t);
        if (!home) continue;
        c.pot = Math.min(c.pot + 30 * dailyArms(t) * MIL_SHARE, 40000);
        const some = Math.min(6, Math.floor(c.pot / m.cost), Math.min((first * 3 + 6 + (full ? factoriesOf(t).mil : 0)) * wishFor(t), Math.floor(peopleOf(t) * 0.03 / 12000)) - n, Math.floor(menOf(t) / m.mp));
        if (some < 1) continue;
        c.pot -= some * m.cost;
        post(t, home, { [name]: some }, 1, 1);
      }
    }

    /* the generals: every front gets divisions by what stands opposite, and attacks where it pays */
    let bound = null, boundDay = -1;
    function onTheWay() {  // state -> divisions of anybody that are marching there
      if (boundDay !== W.day || !bound) { boundDay = W.day; bound = new Map(); for (const t of fighters()) for (const m of W.c[t].mov) bound.set(m.to, (bound.get(m.to) || 0) + sizeOf(m)); }
      return bound;
    }
    const NERVE = { attack: 1.25, balanced: 1.8, hold: 1e9 };
    const stance = (foe) => { const c = country(tag); return (c.post || {})[foe] || (c.post || {})[''] || 'balanced'; };
    function command(t, c) {
      const side = sideOf(t), own = t === tag && !W.ai;
      const free = [];
      let total = 0;
      const coming = {};
      for (const m of c.mov) { const n = sizeOf(m); coming[m.to] = (coming[m.to] || 0) + n; total += n; }
      const attacking = new Set();
      // With the own front torn open, attacks that lead nowhere are broken off: the divisions are needed at home.
      const torn = side.front.filter(f => holder(f.id) === t && !c.arm[f.id] && !coming[f.id]).length > 1;
      const { list } = raids.get(t) || NO_RAIDS;
      for (let i = 0; i < list.length; i += 3) {
        const b = W.bat[list[i]], k = list[i + 1], at = list[i + 2];
        if (!b || !b.from[k]) continue;  // broken off since
        if (torn && (b.p ?? 0.5) < 0.6 && c.arm[at] && !c.arm[at].m) { delete b.from[k]; continue; }
        attacking.add(at);
      }
      if (torn) for (const id in W.bat) if (!Object.keys(W.bat[id].from).length) delete W.bat[id];
      for (const id in c.arm) { const a = c.arm[id]; if (a.m) continue; const n = sizeOf(a); total += n; free.push({ id: Number(id), n, a }); }
      if (!free.length) return;
      // Where divisions are wanted
      const want = new Map(), root = side.root, ours = new Set(free.map(f => root[f.id])), sails = side.ports.size > 0;
      let sum = 0;
      const home = chief(t);
      const ask = (id, w) => { if (!w || !(ours.has(root[id]) || (sails && side.ports.has(root[id])))) return; want.set(id, (want.get(id) || 0) + w); sum += w; };
      for (const f of side.front) {
        const mine = holder(f.id) === t;
        if (!mine && abroad(home, f.id)) continue;  // no troops of Japan for the fronts of its friends in Europe
        let foes = 0, worth = 0;
        for (const x of f.foes) {
          const there = postedAt(x);
          for (let i = 0; i < there.length; i++) { const y = there[i][0], a = there[i][1]; if (side.foes.has(y)) foes += sizeOf(a) * (0.3 + 0.7 * a.h) / Math.max(1, sideOfFoe(y, x)); }
          worth = Math.max(worth, worthOf(stateOf(x)));
        }
        ask(f.id, (1 + foes + worth / 12) * (mine ? 1 : side.with.size > 1 && country(t).lord !== holder(f.id) ? 0.6 : 1));
      }
      const landFront = sum > 0;
      for (const id of shoresOf(side).by.get(t) || NONE) if (!side.hot.has(id)) ask(id, landFront ? 0.25 + worthOf(stateOf(id)) / 60 : 1 + worthOf(stateOf(id)) / 20);
      if (home) ask(home, landFront ? 0.5 : 1);
      if (!sum) return;
      const way = onTheWay();
      const fits = (id) => {
        const there = postedAt(id);
        let n = carries(id, t) * 1.2 - (way.get(id) || 0) + (coming[id] || 0);
        for (let i = 0; i < there.length; i++) { const x = there[i][0]; if (x !== t && side.with.has(x)) n -= sizeOf(there[i][1]); }
        return Math.max(0, n);
      };
      const have = new Map();
      for (const f of free) have.set(f.id, f.n);
      const gaps = [];
      for (const [id, w] of want) { const goal = Math.min(fits(id), total * w / sum), gap = goal - (have.get(id) || 0) - (coming[id] || 0); want.set(id, goal); if (gap >= 0.75) gaps.push([id, gap, (have.get(id) || 0) + (coming[id] || 0) ? 0 : 1]); }
      gaps.sort((a, b) => b[2] - a[2] || b[1] - a[1]);
      let sent = 0;
      for (let [id, gap] of gaps) {
        if (sent >= 10) break;
        while (gap >= 0.75 && sent < 10) {
          let best = null, near = 1e9;
          for (const f of free) {
            if (f.id === id || attacking.has(f.id) || (W.bat[f.id] && side.hot.has(f.id)) || !c.arm[f.id]) continue;
            const spare = f.n - Math.max(want.get(f.id) || 0, side.hot.has(f.id) ? 1 : 0);
            if (spare < 0.75) continue;
            const land = root[f.id] === root[id];
            if (!land && !(sails && side.ports.has(root[f.id]))) continue;
            const far = farOff(f.id, id) + (land ? 0 : 12);
            if (far < near) { near = far; best = f; best.spare = Math.max(1, Math.floor(spare)); }
          }
          if (!best) break;
          const n = Math.min(best.spare, Math.max(1, Math.round(gap)), best.n);
          march(t, best.id, id, n);
          best.n -= n; gap -= n; sent++;
          if (best.n <= 0) free.splice(free.indexOf(best), 1);
        }
      }
      // Fresh divisions from behind relieve the tired ones at the front.
      const rested = free.filter(f => c.arm[f.id] && f.n > 1 && !side.hot.has(f.id) && f.a.o > 0.85);
      if (rested.length) for (const f of free) {
        const a = c.arm[f.id];
        if (!a || a.o > 0.5 || !side.hot.has(f.id) || coming[f.id] || sent >= 14) continue;
        let from = null;
        for (const r of rested) if (r.n > 1 && root[r.id] === root[f.id] && (!from || farOff(r.id, f.id) < farOff(from.id, f.id))) from = r;
        if (!from) break;
        const busy = attacking.has(f.id) || W.bat[f.id], n = Math.min(from.n - 1, Math.ceil(sizeOf(a) / 2), busy ? Math.max(0, Math.floor(fits(f.id) * 1.4) - sizeOf(a)) : 99);
        if (n < 1) continue;
        march(t, from.id, f.id, n);
        from.n -= n; sent++;
        if (!busy && sizeOf(a) > n) { march(t, f.id, from.id, n); f.n -= n; }
      }
      // Too many in one place starve: some go to the rear.
      for (const f of free) {
        if (f.n < 3 || !c.arm[f.id] || attacking.has(f.id) || W.bat[f.id] || (f.a.f ?? 1) > 0.65) continue;
        const rear = (nearTo.get(f.id) || NONE).filter(x => side.with.has(holder(x)) && !side.hot.has(x) && fits(x) > 3);
        if (rear.length) { const x = rear.reduce((a, b) => (fits(b) > fits(a) ? b : a)); march(t, f.id, x, Math.max(1, Math.min(Math.floor(fits(x)), Math.floor(f.n / 3)))); }
      }
      // Attacks, the most promising first
      const tries = [];
      const targets = new Map();
      for (const f of side.front) {
        const a = c.arm[f.id];
        if (!a || a.m || a.h < 0.45) continue;
        if (f.id === home && f.foes.length > 1 && sizeOf(a) < 2 && f.foes.some(x => defendersOf(x, t).length)) continue;  // the capital is not left empty
        for (const x of f.foes) { if (targets.has(x)) targets.get(x).push(f.id); else targets.set(x, [f.id]); }
      }
      for (const [x, froms] of targets) {
        const nerve = own ? NERVE[stance(holder(x))] : c.post[holder(x)] ? NERVE[c.post[holder(x)]] : NERVE.attack + (t.charCodeAt(1) % 3) * 0.1;
        if (nerve > 100) continue;
        const b = W.bat[x], foes = defendersOf(x, t);
        if (!foes.length) { if (!b && !c.mov.some(m => m.to === x && m.take)) tries.push([50 + worthOf(stateOf(x)), x, froms.filter(id => sizeOf(c.arm[id]) > (side.hot.get(id).foes.length > 2 ? 1 : 0) && !attacking.has(id))]); continue; }
        const ready = froms.filter(id => c.arm[id].o > 0.75 && !attacking.has(id) && !W.bat[id]);
        if (!ready.length) continue;
        const side2 = b ? attackersOf(x, b).filter(y => y.t !== t || !ready.includes(y.id)) : NONE;
        if (b && atWar(b.by, t)) continue;
        const odds = oddsOf([...side2, ...ready.map(id => ({ t, id, a: c.arm[id] }))], foes, x);
        if (odds > nerve) tries.push([odds + worthOf(stateOf(x)) / 15, x, ready]);
      }
      tries.sort((a, b) => b[0] - a[0]);
      let begun = 0;
      for (const [, x, froms] of tries) {
        if (begun >= 4) break;
        const some = froms.filter(id => c.arm[id] && !attacking.has(id));
        if (!some.length || !strikeAt(t, x, some)) continue;
        for (const id of some) attacking.add(id);
        begun++;
      }
      let idle = 0;
      if (side.front.length && side.coast.length) for (const f of free) if (c.arm[f.id] && !side.hot.has(f.id)) idle += f.n;
      if ((!side.front.length || idle > 8) && (!own || [...side.foes].some(x => stance(x) === 'attack'))) landing(t, c, side);
      else c.goal = -1;
    }
    const sideOfFoe = (y, x) => { const f = sideOf(y).hot.get(x); return f ? Math.min(3, f.foes.length) : 1; };
    // No enemy can be reached on foot: gather at a port, then cross where few stand.
    function landing(t, c, side) {
      if (!ground || (c.sail || 0) > W.day || !side.coast.length) return;
      c.goal = -1;
      if (t !== tag) { const n = navyOf(t); if (n[0] + n[1] < 12) return; }  // without ships of its own it leaves this to its allies
      const foe = overSeas(side);
      if (!foe || edge(t, foe, 'sea') < (t === tag ? 0.1 : 0.2)) return;
      let best = null, top = -1e9;
      const watch = new Map();
      for (const id of side.coast) {
        if (holder(id) !== t || !side.ports.has(side.root[id])) continue;
        const ready2 = c.arm[id] ? sizeOf(c.arm[id]) : 0;
        for (const x of seaTo(id)) {
          if (!side.foes.has(holder(x)) || (t === tag && !W.ai ? stance(holder(x)) !== 'attack' : c.post[holder(x)] === 'hold')) continue;
          let guards = watch.get(x);
          if (guards === undefined) { guards = 0; for (const y of defendersOf(x, t)) guards += sizeOf(y.a); watch.set(x, guards); }
          const v = Math.min(10, ready2) - guards * 2 + Math.min(10, worthOf(stateOf(x)) / 3) - farOff(id, x);
          if (v > top) { top = v; best = [id, x, ready2, guards]; }
        }
      }
      if (!best) return;
      const [from, to, ready2, guards] = best, need = Math.max(4, guards * 2 + 2);
      c.goal = seaOf(to);  // the fleet goes there first
      if (ready2 >= need && c.arm[from].o > 0.85) {
        if (seaEdge(t, holder(to), to) < (t === tag ? 0.1 : 0.2)) return;
        if (oddsOf([{ t, id: from, a: c.arm[from] }], defendersOf(to, t), to) > 1.1) { strikeAt(t, to, [from]); c.sail = W.day + Math.max(7, Math.round(30 * Math.max(0.2, 1 + mod(t, 'invasion_preparation') + mod(t, 'naval_invasion_prep_speed') * -1))); c.goal = -1; note(t === tag ? 'battle' : 'world', T('Çıkarma: {0} → {1}', countryName(t), plain(stateName(to)))); invasion(t, from, to); }
        else { c.sail = W.day + 60; c.goal = -1; }
        return;
      }
      let short = need - ready2 - c.mov.reduce((n, m) => n + (m.to === from ? sizeOf(m) : 0), 0);
      for (const id of Object.keys(c.arm).map(Number)) {
        if (short <= 0) break;
        if (id === from || c.arm[id].m) continue;
        const n = Math.min(short, sizeOf(c.arm[id]) - 1);
        if (n > 0 && (side.root[id] === side.root[from] || side.ports.has(side.root[id]))) { march(t, id, from, n); short -= n; }
      }
      if (short > 0) c.sail = W.day + 90;
    }
    // THIS is the state that is invaded, ROOT who invades it, FROM where they come from.
    function invasion(t, from, to) { const list = calls.get('on_naval_invasion'); if (list && W.running) for (const body of list) for (const e of parse(body)) if (e.k === 'effect') effects(e.v)(new Ctx(to, t, from, null)); }
    // Wars in which nothing moves any more end where the front stands.
    function tired() {
      const on = fighters();
      for (const t of on) for (const f of country(t).wars) {
        if (t > f || t === tag || f === tag || !country(f).wars.includes(t) || rivalOf(t) === f) continue;
        const since = Math.max(country(t).at0 || 0, country(f).at0 || 0, W.start);
        if (W.day - since > 900 && luck() < 0.05 && !Object.keys(W.bat).some(id => atWar(W.bat[id].by, holder(Number(id))) && [W.bat[id].by, holder(Number(id))].every(x => x === t || x === f))) { whitePeace(t, f); }
      }
    }
    function whitePeace(a, b) {
      peace(a, b);
      goHome();
      looseEnds();
      note(a === tag || b === tag ? 'war' : 'world', T('Barış: {0} - {1}', countryName(a), countryName(b)));
      heed();
    }

    // Whoever watches, or tries something out, can push a country: this is not a move of the game. False: it cannot be done.
    function meddle(what, t, v = '') {
      const c = ownedBy(t).length ? country(t) : null, name = countryName(t), said = (text) => { note('world', T('Müdahale: {0}', text)); touch(t); return true; };
      if (!c) return false;
      if (what === 'more' || what === 'less') {
        const f = factoriesOf(t), sign = what === 'more' ? 1 : -1, part = (n, least) => sign * Math.min(sign > 0 ? Infinity : n, Math.max(least, Math.round(n * 0.25)));
        for (const [b, n] of [['industrial_complex', f.civ], ['arms_factory', f.mil]]) c.offs[b] = (c.offs[b] || 0) + part(n, 2);
        const men = manpower(t), some = Math.max(20000, Math.round(men * 0.25));
        c.mp += sign > 0 ? some : -Math.min(men, some);
        if (warKnown) {
          if (t !== tag) raise(t); else muster();
          const stacks = Object.keys(c.arm), all = stacks.reduce((n, id) => n + sizeOf(c.arm[id]), 0), count = {};
          if (sign > 0) {
            for (const id of stacks) for (const k in c.arm[id].d) count[k] = (count[k] || 0) + c.arm[id].d[k];
            const kind = Object.keys(count).sort((a, b) => count[b] - count[a])[0] || usualTemplate(t);
            if (kind) recruit(t, kind, Math.max(3, Math.round(all * 0.25)));
          } else {
            let owed = 0;
            for (const id of stacks) { owed += sizeOf(c.arm[id]) * 0.25; const n = Math.floor(owed + 0.5); if (n) { owed -= n; strike(t, split(t, id, n)); } }
          }
        }
        factories.clear(); bare.clear(); worked = null;
        return said(sign > 0 ? T('{0} güçlendirildi', name) : T('{0} zayıflatıldı', name));
      }
      if (what === 'rule') {
        if (!ideologies.includes(v) || c.gov === v) return false;
        shiftSupport(c, v, Math.max(0, 60 - (c.pop[v] || 0)));
        setRuler(t, v);
        return said(T('{0}: yönetim artık {1}', name, ideologyName(v)));
      }
      if (what === 'war') {
        if (v === t || !ownedBy(v).length || atWar(t, v)) return false;
        delete c.v[`truce@${v}`]; delete country(v).v[`truce@${t}`];
        said(T('{0}, {1} ülkesine savaş açtı', name, countryName(v)));
        startWar(t, v);
        return atWar(t, v);
      }
      if (what === 'peace') {
        if (!c.wars.length) return false;
        for (const x of [...c.wars]) { whitePeace(t, x); c.v[`truce@${x}`] = country(x).v[`truce@${t}`] = W.day + 365; }
        return said(T('{0} bütün savaşlarını bitirdi', name));
      }
      if (what === 'alone') {
        if (!c.fac) return false;
        leave(t);
        return said(T('{0} ittifakından ayrıldı', name));
      }
      if (what === 'join') {
        const f = W.fac[v];
        if (!f || c.fac === v || f.in.some(x => atWar(x, t))) return false;
        if (c.lord && !f.in.includes(c.lord)) setLord(t, '');  // it does not follow its overlord any more
        join(t, v);
        return said(T('{0} bir ittifaka katıldı: {1}', name, plain(v)));
      }
      if (what === 'split') {
        const before = c.wars.length;
        breakAway(t, [{ k: 'ideology', op: '=', v: v || ideologies.find(g => g !== c.gov) }, { k: 'size', op: '=', v: '0.45' }], self(t));
        return c.wars.length > before && said(T('{0} ikiye bölündü', name));
      }
      return false;
    }

    /* beginning a war: friends come along */
    const callable = (t) => t === tag || !peek(t) || !peek(t).gone;
    function startWar(a, b) {
      if (W.running) W.woke = 1;
      if (!a || !b || a === b || atWar(a, b)) return;
      if (!warKnown) { war(a, b); onAction('on_declare_war', a, b); heed(); return; }
      const x = country(a), y = country(b), helpers = (t, against) => Object.keys(W.c).filter(f => f !== t && f !== against && callable(f) && ownedBy(f).length && allied(t, f) && !allied(f, against) && !country(f).out);
      if (allied(a, b)) { if (x.fac && x.fac === y.fac) quit(a); if (x.lord === b) setLord(a, ''); if (y.lord === a) setLord(b, ''); }
      const attack = [a, ...helpers(a, b)], defend = [b, ...helpers(b, a), ...Object.keys(W.c).filter(f => f !== a && f !== b && country(f).v[`guarantee@${b}`] && !allied(f, a) && ownedBy(f).length)];
      for (const p of attack) for (const q of new Set(defend)) if (p !== q && !attack.includes(q) && !atWar(p, q)) { war(p, q, !(p === a && q === b)); country(p).agg[q] = 1; }
      dropReason(a, b);
      delete x.v[`pact@${b}`]; delete y.v[`pact@${a}`];
      for (const t of [...attack, ...defend]) { const c = country(t); c.at0 = W.day; if (t !== tag) raise(t); }
      x.sin = 1;
      W.threat = clamp(W.threat + clamp(ownedBy(b).length / 4, 2, 8), 0, 100);
      if (attack.includes(tag) || defend.includes(tag)) muster();
      const said = (list) => list.slice(1).map(countryName).join(', ');
      if (attack.length > 1 || defend.length > 1) note(attack.includes(tag) || defend.includes(tag) ? 'war' : 'world', [attack.length > 1 ? T('{0} yanında: {1}', countryName(a), said(attack)) : '', defend.length > 1 ? T('{0} yanında: {1}', countryName(b), said(defend)) : ''].filter(Boolean).join(' · '));
      if (b === tag || (defend.includes(tag) && a !== tag)) stops.push({ kind: 'warn', text: T('{0} sana savaş ilan etti!', countryName(a)) });
      else if (attack.includes(tag) && a !== tag) stops.push({ kind: 'warn', text: T('Müttefikin {0}, {1} ülkesine savaş açtı. Sen de savaştasın.', countryName(a), countryName(b)) });
      if (!worldWar() && (isGreat(a) || isGreat(b)) && !((W.mile.war || 0) > W.day - 20)) { W.mile.war = W.day; tell({ k: 'war', a, b, id: chief(b) }); }
      onAction('on_declare_war', a, b);
      for (const p of attack) for (const q of new Set(defend)) if (atWar(p, q)) onAction('on_war_relation_added', p, q);
      heed();
    }

    // Divisions from scripts: they appear in the state that is meant, else at the capital.
    function recruit(t, name, n, at) {
      const c = country(t);
      if (t === tag) c.div[name] = (c.div[name] || 0) + n;
      if (!warKnown) return;
      if (t !== tag) raise(t);
      const home = typeof at === 'number' && (holder(at) === t || friends(t, holder(at))) ? at : chief(t);
      if (home) post(t, home, { [name]: n }, 1, 1);
    }
    function dismissAt(t, at, name, back) {
      const c = country(t);
      if (t !== tag) raise(t); else muster();
      for (const id of Object.keys(c.arm)) {
        if (at && Number(id) !== at) continue;
        const a = c.arm[id], gone = {};
        for (const k of Object.keys(a.d)) if (!name || k === name) { gone[k] = a.d[k]; delete a.d[k]; }
        if (!sizeOf(a)) dropStack(t, id);
        if (back && t === tag) for (const k in gone) { const need = needOf(k, c); c.mp += need.mp * gone[k]; for (const g in need.gear) putStock(c, g, need.gear[g] * gone[k]); }
        strike(t, gone);
      }
    }
    function claim(id, t, on) { const s = writeState(id); if (s && t) s.clm = [...(s.clm || NONE).filter(x => x !== t), ...(on ? [t] : NONE)]; }

    /* ----- the other countries: what they want, and how they answer

       Their own trees are not played. Once a month each of them looks around: who is weaker, who thinks alike, who
       has to be helped. Countries that nobody has touched cost a few steps a month. */

    // An ideology of the mod says which of the four the computer plays it like; else its name tells.
    const LIKE = [['ai_democratic', 'd'], ['ai_fascist', 'f'], ['ai_communist', 'c'], ['ai_neutral', 'n']];
    const natureOf = (t) => natureIn(groupOf((peek(t) || {}).gov || (nations.get(t) || {}).gov || ''));
    const natureIn = once((g) => { const ast = parse((play.ideologies || {})[g] || ''), said = LIKE.find(([k]) => get(ast, k) === 'yes'); return said ? said[1] : /democ|liber|republic/i.test(g) ? 'd' : /fasc|nazi|imper|totalit/i.test(g) ? 'f' : /commun|social|marx|bolsh/i.test(g) ? 'c' : 'n'; });
    const EAGER = { f: 0.07, c: 0.03, n: 0.008, d: 0 };
    let bordering = new Map(), borderStamp = -1, everyone = null;
    function bordersOf(t) {  // countries that can be reached on foot, or over a narrow sea
      if (borderStamp !== moves) { bordering.clear(); borderStamp = moves; everyone = null; }
      let list = bordering.get(t);
      if (list) return list;
      const land = new Set(), sea = new Set();
      if (ground) for (const id of heldBy(t)) { for (const n of nearTo.get(id) || NONE) land.add(holder(n)); if (coastal(id)) for (const n of seaTo(id)) sea.add(holder(n)); }
      for (const s of [land, sea]) { s.delete(t); s.delete(''); }
      bordering.set(t, list = { land: [...land], sea: [...sea].filter(x => !land.has(x)) });
      return list;
    }
    const living = () => { if (borderStamp !== moves || !everyone) { bordersOf(tag); everyone = everyCountry().sort(); } return everyone; };
    const powerOf = (t) => { const m = mightOf(t, usualTemplate(t)); return divisionsOf(t) * clamp(m.wd / 18, 0.5, 2) + factoriesOf(t).mil * 0.4 + 0.5; };
    const helpersOf = (t, against) => living().filter(x => x !== t && x !== against && !country(x).out && (allied(t, x) || country(x).v[`guarantee@${t}`]) && !allied(x, against));
    const strengthWith = (t, against) => powerOf(t) + helpersOf(t, against).reduce((n, x) => n + powerOf(x) * 0.6, 0);
    const pact = (a, b) => Boolean(country(a).v[`pact@${b}`] || country(b).v[`pact@${a}`]);
    const claimsOn = (t, x) => { let n = 0; for (const id of ownedBy(x)) { const s = stateOf(id); if (s.cores.includes(t)) n += 2; else if ((s.clm || NONE).includes(t)) n++; } return n; };
    const justifyDays = (t, on = '') => Math.max(10, Math.round((120 - W.threat * 0.9) * Math.max(0.1, 1 + mod(t, 'justify_war_goal_time') + (on ? mod(on, 'enemy_justify_war_goal_time') : 0) + (mod(t, 'justify_war_goal_when_in_major_war_time') && country(t).wars.some(isGreat) ? mod(t, 'justify_war_goal_when_in_major_war_time') : 0))));
    // The tension of the world that a country needs before it may do so; null: its ideology and its spirits do not say.
    const calmLimit = (t, key, on = '') => { const m = modifiersOf(t); return key in m || (on && `${key}_against@${on}` in m) ? (m[key] || 0) + (on ? m[`${key}_against@${on}`] || 0 : 0) : null; };
    const tooCalm = (t, key, on = '') => { const n = calmLimit(t, key, on); return n !== null && W.threat / 100 < n - 1e-9 ? T('Dünya gerginliği en az {0} olmalı', T('%{0}', num(n * 100))) : ''; };
    const strongest = (list) => list.reduce((a, b) => (!a || factoriesOf(b).all > factoriesOf(a).all ? b : a), '');

    function justify(t, on) {
      W.just[t] = { on, at: W.day + justifyDays(t, on) };
      if (on === tag) { note('war', T('{0} sana karşı savaş gerekçesi hazırlıyor', countryName(t)), { bad: 1 }); stops.push({ kind: 'warn', text: T('{0} sana karşı savaş gerekçesi hazırlıyor.', countryName(t)) }); }
      else if (t === tag || allied(on, tag)) note('war', T('{0}, {1} ülkesine karşı savaş gerekçesi hazırlıyor', countryName(t), countryName(on)));
      W.threat = clamp(W.threat + 1, 0, 100);
    }
    /* What the others did in history: [{ d: date, t: tag, name, when: conditions, do: effects }]. The ready-made world
       brings it along. A deed waits some weeks for its conditions; then it has no place in this game any more. The
       played country makes its own history. Until the last of these days the others start no wars of their own, unless
       the player has begun one: then they may turn against the player. */
    const PATIENCE = 60;
    let deeds = null;
    const readDeeds = () => deeds || (deeds = (play.history || []).filter(h => h.t !== tag).map(h => ({ ...h, at: dayOf(h.d), when: conditions(parse(h.when)), run: effects(parse(h.do)) })).sort((a, b) => a.at - b.at));
    const deedsBefore = (day) => { const i = readDeeds().findIndex(h => h.at > day); return i < 0 ? deeds.length : i; };
    // Focuses that history has a day for are not taken before it, and neither is what would shut them out.
    let dueAt = null;
    const awaited = (t, id) => {
      if (!dueAt) dueAt = new Map(readDeeds().map((h, i) => [`${h.t}|${h.name}`, i]));
      const i = dueAt.get(`${t}|${id}`);
      return i !== undefined && (i >= W.past || W.late.includes(i));
    };
    const toCome = (t, f) => Boolean(W.hist && W.live) && (awaited(t, f.id) || f.rivals.some(r => awaited(t, r.id)));
    const onCourse = () => Boolean(W.hist && deeds && deeds.length && W.day <= deeds[deeds.length - 1].at + PATIENCE);
    function historyDay() {
      if (!W.hist || !readDeeds().length) return;
      while (W.past < deeds.length && deeds[W.past].at <= W.day) W.late.push(W.past++);
      if (W.late.length) W.late = W.late.filter((i) => {
        const h = deeds[i], c = self(h.t);
        if (W.day > h.at + PATIENCE || exists(h.t) === false) return false;
        if (country(h.t).out || h.when(c) !== true) return true;
        country(h.t).done[h.name] = W.day;
        frontiers.delete(h.t);
        const said = text(h.name, c);
        if (said && said !== h.name) note('news', `${countryName(h.t)}: ${said}`, { t: h.t });  // some days have nothing to tell
        h.run(c);
        return false;
      });
    }
    // Every day: reasons for war that are ready, and a thirtieth of the countries.
    function worldDay() {
      for (const t in W.just) {
        const { on, at: ready } = W.just[t];
        if (exists(on) === false || exists(t) === false || atWar(t, on) || country(t).out) { delete W.just[t]; continue; }
        onAction('on_justifying_wargoal_pulse', t, on);
        if (ready > W.day || !W.just[t]) continue;
        delete W.just[t];
        giveReason(t, on);
        if (t === tag) { note('war', T('Savaş gerekçesi hazır: {0}', countryName(on)), { good: 1 }); stops.push({ kind: 'warn', text: T('Savaş gerekçesi hazır: {0}. Artık savaş ilan edebilirsin.', countryName(on)) }); }
        else if (!allied(t, on) && !pact(t, on) && !truce(t, on) && strengthWith(t, on) > strengthWith(on, t) * 1.1) startWar(t, on);
      }
      if (!W.live || !warKnown) return;
      historyDay();
      const list = living(), turn = W.day % 30;
      for (let i = turn; i < list.length; i += 30) if (list[i] !== tag) { think(list[i]); if (!byHand(list[i])) sendWishes(list[i]); }
      if (!turn) W.threat = Math.max(0, W.threat - 0.4);
      if (W.day % 10 === 4) helpOut();
      if (W.mile.tense !== 2 && W.threat >= (W.mile.tense ? 100 : 50)) { W.mile.tense = W.threat >= 100 ? 2 : 1; tell({ k: 'tense', n: W.mile.tense * 50 }); }
      if (!worldWar() && W.mile.world && !W.great.some(t => country(t).wars.some(isGreat))) { tell({ k: 'dawn', n: W.day - W.mile.world, dead: allDead() }); W.mile.world = 0; }
      if (dateOf(W.day)[2] === 1) balance();
    }

    /* ----- turning points

       What nobody should miss: a great power goes to war or falls, a capital is lost, a country breaks in two. Each is
       told once, as a note with everything the page needs for its own window. The first of a month the great powers are
       counted anew; who is at war stays one until the war is over. */
    const SUPER = /super[ _.-]?event/i, POCKET = 20, GREATS = 8;
    const peoplesOf = (t) => { let n = 0; for (const id of ownedBy(t)) n += stateOf(id).mp || 0; return n * grown(t); };
    // Whom a country stands with: its alliance, that of its master, else itself.
    const blocOf = (t) => { const c = peek(t) || NOTHING; return c.fac || (c.lord && c.lord !== t ? (peek(c.lord) || NOTHING).fac || c.lord : t); };
    // The wars of the world, each between two sides.
    function warsNow() {
      const wars = new Map(), add = (list, t) => { if (!list.includes(t)) list.push(t); };
      for (const t of living()) for (const x of country(t).wars) {
        const a = blocOf(t), b = blocOf(x);
        if (a > b || (a === b && t > x)) continue;  // seen from the other side
        const key = a === b ? `${t} ${x}` : `${a} ${b}`, w = wars.get(key) || wars.set(key, { a: { bloc: a, in: [] }, b: { bloc: b, in: [] }, since: W.day, battles: 0 }).get(key);
        add(w.a.in, t); add(w.b.in, x);
        w.since = Math.min(w.since, begun(t, x));
      }
      const size = (t) => factoriesOf(t).all, names = (s) => { s.in.sort((x, y) => size(y) - size(x)); s.name = W.fac[s.bloc] && s.in.length > 1 ? plain(s.bloc) : countryName(s.in.includes(s.bloc) ? s.bloc : s.in[0]); s.divisions = s.in.reduce((n, t) => n + divisionsOf(t), 0); s.dead = Math.round(s.in.reduce((n, t) => n + (country(t).dead || 0), 0)); 
        // How much of its own land the side has lost, each country by its industry.
        let all = 0, gone = 0;
        for (const t of s.in) { const n = size(t) + 3; all += n; gone += n * (country(t).out ? 1 : lostShare(t)); }
        s.lost = gone / all;
      };
      for (const w of wars.values()) {
        for (const id in W.bat) { const h = holder(Number(id)), { by } = W.bat[id]; if ((w.a.in.includes(by) && w.b.in.includes(h)) || (w.b.in.includes(by) && w.a.in.includes(h))) w.battles++; }
        if (warKnown) { names(w.a); names(w.b); } else for (const s of [w.a, w.b]) Object.assign(s, { name: countryName(s.in[0]), divisions: 0, dead: 0, lost: 0 });
      }
      return [...wars.values()].sort((a, b) => b.a.in.length + b.b.in.length - a.a.in.length - a.b.in.length || a.since - b.since);
    }
    const allDead = () => { let n = 0; for (const t in W.c) n += W.c[t].dead || 0; return Math.round(n); };
    function rankPowers() {
      const size = (t) => factoriesOf(t).all, list = statesKnown ? living().filter(t => !(peek(t) || NOTHING).was).sort((a, b) => size(b) - size(a) || (a < b ? -1 : 1)).slice(0, GREATS) : [tag];
      const top = list.length ? size(list[0]) * 0.12 : 0, war = W.great.filter(t => !list.includes(t) && peek(t) && !W.c[t].gone && W.c[t].wars.length);
      W.great = [...list.filter(t => size(t) >= top || W.great.includes(t)), ...war];
    }
    function balance() {
      rankPowers();
      const dead = allDead(), step = [1e6, 5e6, 1e7, 2e7, 3e7, 5e7, 8e7].filter(n => dead >= n).length;
      if (step > (W.mile.dead || 0)) { W.mile.dead = step; tell({ k: 'dead', n: [1, 5, 10, 20, 30, 50, 80][step - 1] }); }
      if (!warKnown) return;
      const camps = {};
      let all = 0;
      for (const t of living()) { const n = factoriesOf(t).all, of = blocOf(t); camps[of] = (camps[of] || 0) + n; all += n; }
      const best = Object.keys(camps).reduce((a, b) => (!a || camps[b] > camps[a] ? b : a), ''), part = all ? camps[best] / all : 0;
      if (part > 0.7 && W.mile.top !== best && living().length > 10) { W.mile.top = best; tell({ k: 'empire', a: W.fac[best] ? W.fac[best].lead : best, f: W.fac[best] ? best : countryName(best), n: Math.round(part * 100) }); }
    }
    // Three great powers on two sides make a world war. Whoever fights a war of their own beside it does not count.
    function worldWar() {
      if (W.mile.world || !warKnown) return false;
      const on = W.great.filter(t => country(t).wars.some(isGreat) && !country(t).out);
      let one = NONE, other = NONE;
      for (const t of on) {
        const foes = on.filter(x => atWar(t, x)), with_ = on.filter(x => x === t || (!foes.includes(x) && foes.some(y => atWar(x, y))));
        if (foes.length + with_.length > one.length + other.length) { one = with_; other = foes; }
      }
      if (one.length + other.length < 3) return false;
      Object.assign(W.mile, { world: W.day, worlds: (W.mile.worlds || 0) + 1 });
      tell({ k: 'world', a: one[0], b: other[0], one: one.map(countryName).join(', '), other: other.map(countryName).join(', '), n: W.mile.worlds });
      return true;
    }
    const thousands = (n) => (n >= 1e6 ? T('{0} milyon', num(n / 1e6, 1)) : n >= 1e3 ? T('{0} bin', num(Math.round(n / 1e3))) : num(n));
    const SAID = {
      war: (s, a, b) => [T('Savaş: {0} - {1}', a, b), T('{0} sınırı geçti, {1} silah başına çağrıldı. Söz artık generallerde.', a, b)],
      world: s => [s.n > 1 ? T('Yeni bir dünya savaşı') : T('Dünya Savaşı'), T('Bir yanda {0}, öte yanda {1}. Bu savaşın cephesi bütün dünya.', s.one, s.other)],
      fall: (s, a, b) => [T('{0} teslim oldu', a), T('Karşısındaki güç: {0}. Geride {1} günlük savaş ve {2} kayıp kaldı.', b, s.n, thousands(s.dead))],
      capital: (s, a, b, at) => [T('{0}: başkent düştü', a), T('{2} artık {1} bayrağı altında. {0} başkentsiz kaldı, ama savaş bitmedi.', a, b, at)],
      freed: (s, a, b, at) => [T('{0}: başkent geri alındı', a), T('{0} başkentine geri döndü ({1}). Sokaklar uzun süre sonra ilk kez kalabalık.', a, at)],
      civil: (s, a) => [T('İç savaş: {0}', a), T('Dün aynı bayrağın altında duranlar bugün karşı karşıya. Ülke ikiye bölündü.')],
      whole: s => [s.title, T('Silahlar sustu, ülke yeniden tek. Yaranın kapanması ise yıllar alacak.')],
      bloc: (s, a) => [T('Yeni ittifak: {0}', s.f), T('Kurucusu {0}. Haritadaki çizgiler kalınlaşıyor.', a)],
      joins: (s, a) => [T('{0} tarafını seçti', a), T('{0} artık bir büyük güç daha kalabalık. Denge değişti.', s.f)],
      turn: (s, a) => [T('{0}: yönetim değişti', a), T('Yeni yönetim: {0}. Komşular haritaya artık başka gözle bakıyor.', ideologyName(s.g))],
      annex: (s, a, b) => [T('{0} haritadan silindi', b), T('{0} yeni sınırlarını savaşmadan çizdi.', a)],
      rising: (s, a, b, at) => [T('Ayaklanma: {0}', at), T('{0} halkı silaha sarıldı, {1} bayrağı indirildi. Dağlar ve sokaklar artık direnişin.', at, b)],
      pocket: (s, a, b, at) => [T('Büyük kuşatma: {0}', at), T('{0} tümen çemberde kaldı ve teslim oldu. Cephede koca bir boşluk var: {1}.', s.n, a)],
      tense: s => (s.n < 100 ? [T('Barut fıçısı'), T('Dünya gerginliği yarıyı geçti. Elçiler bavul topluyor, fabrikalar gece de çalışıyor.')] : [T('Geri dönüş yok'), T('Dünya gerginliği en üst noktada. Artık kimse barıştan söz etmiyor.')]),
      dead: s => [T('{0} milyon kayıp', s.n), T('Savaşlardaki asker kaybı {0} milyonu geçti. Sayılar büyüdükçe isimler kayboluyor.', s.n)],
      peace: s => [T('Barış: {0}', s.names), [T('Masanın kazanan tarafı: {0}.', s.by), s.n > 0 ? T('{0} eyalet el değiştirdi.', s.n) : ''].filter(Boolean).join(' ')],
      dawn: s => [T('Silahlar sustu'), T('Büyük güçler arasında savaş kalmadı. {0} gün sürdü, {1} kayıp verildi.', s.n, thousands(s.dead))],
      empire: s => [T('Tek gücün dünyası'), T('Dünyadaki fabrikaların yüzde {0} kadarı tek elde: {1}. Karşısında duracak kimse kalmadı.', s.n, s.f)],
      atom: (s, a, b, at) => [s.n > 1 ? T('Atom bombası: {0}', at) : T('Atom çağı başladı'), T('{0} bir atom bombası attı: {1}. Savaş bir daha eskisi gibi olmayacak.', a, at)],
      mod: s => [s.title, s.text],
    };
    function tell(s) {
      if (!W.running || W.quiet) return;
      const [title, says] = SAID[s.k](s, s.a ? countryName(s.a) : '', s.b ? countryName(s.b) : '', s.id ? plain(stateName(s.id)) : '');
      if (W.calm && play.extra === false && s.k !== 'mod') { note('war', title); return; }  // only the mod speaks up in the quiet world
      const x = { k: s.k, title, text: says, ...(s.a ? { a: s.a } : {}), ...(s.b ? { b: s.b } : {}), ...(s.id ? { id: s.id } : {}), ...(s.n ? { n: s.n } : {}), ...(s.g ? { g: s.g } : {}), ...(s.pic ? { pic: s.pic } : {}) };
      note('super', title, { s: x });
      stops.push({ kind: 'super', day: W.day, ...x });
    }

    /* atom bombs: whoever is large enough and at war in the last years of the war builds them, and scripts can give them */
    const ATOM_FROM = dayOf('1945.6.1'), ATOM_SIZE = 90;
    function atomBomb(by, id) {
      const s = writeState(id);
      if (!s) return;
      const owner = country(s.owner);
      soon('on_nuke_drop', by, id);
      for (const k of ['industrial_complex', 'arms_factory', 'dockyard', 'infrastructure']) if (s.b[k]) s.b[k] = Math.floor(s.b[k] * 0.4);
      works++;
      s.mp = Math.round((s.mp || 0) * 0.85);
      s.ash = W.day;
      for (const [, a] of postedAt(id)) { a.h *= 0.5; a.o = 0; }
      owner.hit++; owner.ws = clamp(owner.ws - 0.15, 0, 1);
      W.threat = clamp(W.threat + 5, 0, 100);
      W.mile.atoms = (W.mile.atoms || 0) + 1;
      // The first one, and the first on each country, are for everybody to see.
      if (owner.hit === 1) tell({ k: 'atom', a: by, b: s.owner, id, n: W.mile.atoms });
      else note('war', T('Atom bombası: {0}', plain(stateName(id))), { t: by });
      if (warKnown && !owner.out && owner.wars.length && beaten(s.owner)) capitulate(s.owner, by);
      heed();
    }
    // Once a month. The bomb goes where most is lost.
    function atomDay() {
      for (const [i, t] of W.great.entries()) {
        const c = country(t), foe = strongest(c.wars.filter(x => !country(x).out && isGreat(x)));
        if (!foe || c.out) continue;
        if (full && W.day >= ATOM_FROM + i * 270 && factoriesOf(t).all >= ATOM_SIZE && luck() < 0.4 * Math.max(0, 1 + mod(t, 'nuclear_production_factor'))) c.nuk = (c.nuk || 0) + 1;
        if (!c.nuk || (t === tag && !W.ai)) continue;
        const worth = (id) => { const s = stateOf(id); return worthOf(s) + (s.b.industrial_complex || 0) + (s.b.arms_factory || 0); };
        const at = heldBy(foe).filter(id => stateOf(id).owner === foe && !(stateOf(id).ash > W.day - 700)).reduce((a, b) => (!a || worth(b) > worth(a) ? b : a), 0);
        if (at) { c.nuk--; atomBomb(t, at); }
      }
    }
    // Great powers at peace send volunteers to a small country that fights another kind: dictators to their like, and
    // communists also to whoever fights a fascist. Only the weaker side gets them, and no more than make it as strong as
    // the other: they prolong such a war and do not decide it.
    function helpOut() {
      const small = living().filter(x => W.c[x] && W.c[x].wars.length && !isGreat(x) && !W.c[x].fac && !W.c[x].out);
      if (!small.length) return;
      const wants = (t, x) => { const a = natureOf(t), b = natureOf(x), foes = country(x).wars; return a !== 'd' && a !== '' && foes.every(w => !isGreat(w) && natureOf(w) !== a) && (b === a || (a === 'c' && foes.some(w => natureOf(w) === 'f'))); };
      const behind = (x) => country(x).wars.reduce((n, w) => n + divisionsOf(w), 0) - divisionsOf(x);
      for (const t of greatOnes()) {
        const c = country(t);
        if ((t === tag && !W.ai) || c.wars.length || c.lord || mayDo(t, 'can_send_volunteers') === false || tooCalm(t, 'send_volunteers_tension')) continue;
        const x = small.find(y => y !== t && wants(t, y) && behind(y) > 0 && guestRoom(t, y) > 0);
        if (x && luck() < 0.3) sendGuests(t, x, Math.min(2, behind(x), guestRoom(t, x)));
      }
    }
    function think(t) {
      const c = country(t), kind = natureOf(t);
      if (c.out || c.lord || !heldBy(t).length) return;
      if (c.wars.length) {
        if (!c.fac) {  // the enemy of an enemy
          const f = Object.keys(W.fac).find(n => W.fac[n].in.some(x => country(x).wars.some(w => c.wars.includes(w))) && !W.fac[n].in.some(x => atWar(x, t)));
          if (f && luck() < 0.4) enter(t, f);
        }
        if (c.wars.includes(tag) && !c.fac && !W.mail.some(m => m.from === t) && W.day - (c.at0 || W.start) > 300 && luck() < 0.15 && (lostShare(t) > 0.25 || !Object.keys(W.bat).length)) letter('peace', t);
        return;
      }
      const course = onCourse();
      if (full && (!course || !groveOf(t).ready)) for (const k in c.v) {  // its own tree has given it a reason for war
        if (!c.v[k] || !k.startsWith('wargoal@')) continue;
        const x = k.slice(8);
        if (exists(x) === false || country(x).out || allied(t, x) || pact(t, x) || truce(t, x)) continue;
        if (strengthWith(t, x) > strengthWith(x, t) * (0.8 + 0.4 * luck())) { startWar(t, x); return; }
      }
      if (course && !country(tag).sin) return;
      if (c.fac && W.fac[c.fac] && W.fac[c.fac].lead === t) invite(t, kind);
      else if (!c.fac && kind !== 'n' && W.threat > (kind === 'd' ? 35 : 15) && luck() < 0.2 * Math.max(0, 1 + mod(t, 'ai_join_ally_desire_factor') / 100)) {
        const f = Object.keys(W.fac).find(n => natureOf(W.fac[n].lead) === kind && !W.fac[n].in.some(x => country(x).wars.length && natureOf(x) !== kind));
        if (f) enter(t, f);
        else if (strongest(living().filter(x => x !== tag && natureOf(x) === kind && !country(x).fac && !country(x).lord)) === t) { found(t, T('{0} İttifakı', countryName(t))); heed(); note('world', T('Yeni ittifak: {0}', country(t).fac)); onAction('on_create_faction', t, t); }
      }
      if (kind === 'd' && W.threat > 20 && luck() < 0.12) {
        const weak = bordersOf(t).land.filter(x => !country(x).fac && !country(x).lord && !c.v[`guarantee@${x}`] && powerOf(x) < powerOf(t) && natureOf(x) !== 'f');
        if (weak.length) { const x = weak[Math.floor(luck() * weak.length)]; c.v[`guarantee@${x}`] = 1; note(x === tag ? 'war' : 'world', T('{0}, {1} ülkesinin bağımsızlığını garanti etti', countryName(t), countryName(x)), x === tag ? { good: 1 } : {}); onAction('on_guarantee', t, x); }
      }
      if (W.just[t] || (W.day - W.start < 300 && W.threat < 20) || luck() > EAGER[kind] * (1 + W.threat / 60) * Math.max(0, 1 + mod(t, 'ai_focus_aggressive_factor') + mod(t, 'ai_badass_factor') - mod(t, 'ai_focus_peaceful_factor'))) return;
      const { land, sea } = bordersOf(t);
      let best = '', top = 1.5;
      for (const x of land.length ? land : sea) {
        const o = country(x);
        if (course && x !== tag && !allied(x, tag)) continue;
        if (o.gone || o.out || allied(t, x) || pact(t, x) || truce(t, x) || (o.lord && allied(t, o.lord))) continue;
        const v = strengthWith(t, x) / Math.max(1, strengthWith(x, t)) * (1 + Math.min(1, claimsOn(t, x) * 0.3)) * (natureOf(x) === kind ? 0.55 : 1) * (land.length ? 1 : 0.6) * clamp(1 + spite(t, x) / 100, 0, 4);
        if (v > top) { top = v; best = x; }
      }
      if (best) { if (c.v[`wargoal@${best}`]) startWar(t, best); else justify(t, best); }
    }
    function enter(t, name, asked = false) {  // asked: by the alliance, not the other way round
      join(t, name);
      const f = W.fac[name];
      note(f.in.includes(tag) ? 'war' : 'world', T('{0} ittifaka katıldı: {1}', countryName(t), name), f.in.includes(tag) ? { good: 1 } : {});
      if (asked) soon('on_offer_join_faction', f.lead, t); else soon('on_join_faction', t, f.lead);
      // Whoever joins fights beside the others.
      for (const x of f.in) if (x !== t) for (const w of [...country(x).wars]) if (!f.in.includes(w) && !atWar(t, w) && exists(w)) { war(t, w, true); country(t).at0 = W.day; raise(t); }
      pacts++;
      heed();
    }
    function invite(t, kind) {
      if (luck() > 0.25 * Math.max(0, 1 + mod(t, 'ai_get_ally_desire_factor') / 100)) return;
      const c = country(t), list = [...bordersOf(t).land, ...bordersOf(t).sea].filter(x => !country(x).fac && !country(x).lord && natureOf(x) === kind && !country(x).wars.length && !atWar(x, t));
      if (!list.length) return;
      const dear = list.reduce((a, b) => (spite(t, b) < spite(t, a) ? b : a)), x = spite(t, dear) < 0 ? dear : list[Math.floor(luck() * list.length)];
      if (x !== tag) { if (W.threat > 10) enter(x, c.fac, true); } else if (!W.ai && !W.mail.length && W.day - (W.asked || -999) > 200) { W.asked = W.day; letter('join', t); }
    }
    function letter(k, from) { if (W.ai) return; W.mail.push({ k, from, d: W.day }); stops.push({ kind: 'mail' }); }

    // How another country answers a proposal: reasons with their weight; it agrees above zero.
    function opinionOn(what, t) {
      const c = country(t), me = country(tag), why = [], add = (text, n) => { if (Math.round(n)) why.push([text, Math.round(n)]); };
      const like = (c.op[tag] || { n: 0 }).n;
      if (what === 'peace') {
        add(T('Savaşı bırakmak istemiyor'), -30);
        add(T('Kaybettiği topraklar'), lostShare(t) * 160);
        add(T('Senin kaybettiğin topraklar'), -lostShare(tag) * 160);
        add(T('Savaş uzadı'), Math.min(40, (W.day - Math.max(W.start, me.at0 || 0, c.at0 || 0)) / 18));
        if (c.wars.length > 1) add(T('Başka savaşları var'), 12 * (c.wars.length - 1));
      } else {
        const enemy = c.wars.some(w => me.wars.includes(w)), ratio = powerOf(tag) / Math.max(1, powerOf(t));
        add(T('Çekingenlik'), what === 'pact' ? -10 : -45);
        if (c.gov && me.gov) add(natureOf(t) === natureOf(tag) ? T('Aynı yönetim') : T('Farklı yönetim'), natureOf(t) === natureOf(tag) ? 30 : what === 'pact' ? -10 : -30);
        add(T('Sana bakışı'), clamp(like, -100, 100) / 2);
        const taste = me.gov ? mod(t, `${groupOf(me.gov)}_acceptance`) : 0;  // some countries like to deal with an ideology, whatever their own is
        add(T('İdeolojine yakınlık'), Math.abs(taste) <= 1 ? taste * 100 : taste);
        if (enemy) add(T('Ortak düşman'), 50);
        add(T('Dünya gerginliği'), W.threat * (what === 'pact' ? 0.2 : 0.45));
        add(what === 'ask' ? T('Gücün') : T('Senin gücün'), clamp(Math.log2(Math.max(0.05, ratio)) * 14, -30, 30));
        if (what === 'pact' && EAGER[natureOf(t)] > 0.05 && ratio < 0.7) add(T('Senin topraklarını istiyor'), -40);
        if (what === 'join' && me.wars.length && !enemy) add(T('Savaştasın'), -35);
        add(T('Yapay zekâ stratejisi'), clamp(-spite(t, tag), -200, 200) / 2);
      }
      return { why, sum: why.reduce((n, x) => n + x[1], 0) };
    }
    // What a month of better relations brings, and what it costs a day.
    const LIKING = 10, TALKS = RULE('BASE_IMPROVE_RELATION_SAME_IDEOLOGY_GROUP_MAINTAIN_COST', 0.2), TALKS_OTHER = RULE('BASE_IMPROVE_RELATION_DIFFERENT_IDEOLOGY_GROUP_MAINTAIN_COST', 0.4);
    function monthlyLiking(t, x) {
      const m = modifiersOf(t), like = groupOf(country(t).gov) === groupOf(country(x).gov);
      return Math.max(0, (LIKING + (m.opinion_gain_monthly || 0) + (like ? m.opinion_gain_monthly_same_ideology || 0 : 0)) * Math.max(0, 1 + (m.opinion_gain_monthly_factor || 0) + (like ? m.opinion_gain_monthly_same_ideology_factor || 0 : 0)));
    }
    const talks = (t) => (country(t).rel || NONE).reduce((n, x) => n + (groupOf(country(t).gov) === groupOf(country(x).gov) ? TALKS : TALKS_OTHER), 0);
    function talkDay(t) {
      const c = country(t);
      c.rel = c.rel.filter(x => exists(x) !== false && !atWar(t, x) && (country(x).op[t] || { n: 0 }).n < 100);
      for (const x of c.rel) likes(x, t, monthlyLiking(t, x) / 30);
    }
    /* What the mod adds to diplomacy (common/scripted_diplomatic_actions): ROOT sends it, THIS is the country that it goes to.
       A person who is asked gets it as an event of two options, the computer answers by `ai_acceptance`. */
    const motions = new Map();
    for (const [id, body] of Object.entries(play.motions || NOTHING)) compiled(`motion:${id}`, () => {
      const ast = parse(body), part = (...keys) => effects(keys.flatMap(k => get(ast, k, []) || NONE)), said = (k, end) => { const key = get(ast, k, ''); return (typeof key === 'string' && text(key)) || text(`${id.toUpperCase()}_${end}`); };
      const wants = get(ast, 'ai_acceptance', NONE), own = wants.length && wants.some(e => !isList(e.v) || e.k === 'modifier'), yes = get(ast, 'complete_effect', NONE), no = get(ast, 'reject_effect', NONE);
      const x = {
        id, name: said('title', 'TITLE') || text(id) || id, may: conditions(get(ast, 'allowed', [])), shown: conditions(get(ast, 'visible', [])), ready: conditions(get(ast, 'selectable', [])), needs: get(ast, 'selectable', NONE),
        cost: number(get(ast, 'cost', '0')), command: number(get(ast, 'command_power', '0')), asks: get(ast, 'requires_acceptance') !== 'no', sent: part('on_sent_effect'), done: effects(yes), denied: effects(no), yes, no,
        likes: own ? [[id, weight(wants, 0)]] : wants.map(e => [e.k, weight(e.v, 0)]), wish: weight(find(ast, 'ai_desire') ? get(ast, 'ai_desire') : undefined, 0),
      };
      motions.set(id, x);
      const flip = (c) => { const y = new Ctx(c.r, c.f, c.r, null); y.tg = c.o.tg; return y; }, option = (label, list, run) => ({ label, names: NONE, when: () => true, ai: () => 1, ast: list, run: c => run(flip(c)) });
      eventCache.set(`motion:${id}`, {
        id: `motion:${id}`, type: 'country_event', title: x.name, desc: said('receive_description', 'REQUEST_DESC') || said('send_description', 'SEND_DESC') || '', picture: '', once: false, when: () => true, asks: NONE, now: nothing, after: nothing,
        hidden: false, major: false, toSender: true, seenBy: null, super: false, titles: NONE, descs: NONE, mean: null, options: [option(T('Kabul et'), yes, x.done), option(T('Reddet'), no, x.denied)],
      });
    });
    const motionScope = (t, to) => new Ctx(to, t, to, null);
    const agreed = (m, c) => { const why = m.likes.map(([k, n]) => [plain(text(k)) || k.replace(/_/g, ' '), Math.round(n(c) || 0)]).filter(x => x[1]); return { why, sum: why.reduce((n, x) => n + x[1], 0) }; };
    // Whether a country can send it: null when it is not there at all, else what stands in the way.
    function motionState(m, t, to) {
      const c = motionScope(t, to), me = country(t);
      if (t === to || exists(to) === false || m.may(c) === false || m.shown(c) === false) return null;
      return m.ready(c) === false ? 'needs' : (valueOf(m.cost, c) || 0) > me.pp ? 'power' : (valueOf(m.command, c) || 0) > me.cp ? 'command' : '';
    }
    function sendMotion(id, to, t = tag) {
      const m = motions.get(id);
      if (!m || motionState(m, t, to) !== '') return false;
      const c = motionScope(t, to), me = country(t), known = byHand(t) || byHand(to);
      me.pp -= valueOf(m.cost, c) || 0;
      me.cp -= valueOf(m.command, c) || 0;
      if (known) note('decision', `${countryName(t)} → ${countryName(to)}: ${plain(m.name)}`);
      nested(() => record('motion', id, t, () => {
        m.sent(c);
        if (!m.asks) { m.done(c); return; }
        if (byHand(to)) { fire({ id: `motion:${id}`, to, from: t }); return; }
        const yes = agreed(m, c).sum > 0;
        if (known) note('other', yes ? T('{0} kabul etti: {1}', countryName(to), plain(m.name)) : T('{0} reddetti: {1}', countryName(to), plain(m.name)));
        (yes ? m.done : m.denied)(c);
      }));
      return true;
    }
    // Once a month a country of the computer looks at those it has to do with: its neighbours, friends, enemies and the players.
    function sendWishes(t) {
      if (!motions.size) return;
      const c = country(t), about = new Set([...(W.ai ? NONE : [tag, ...(W.men || NONE)]), ...c.wars, ...(c.fac && W.fac[c.fac] ? W.fac[c.fac].in : NONE), ...(c.lord ? [c.lord] : NONE), ...(ground ? bordersOf(t).land : NONE)]);
      about.delete(t);
      for (const m of motions.values()) for (const to of about) if (motionState(m, t, to) === '' && m.wish(motionScope(t, to)) > 0) { sendMotion(m.id, to, t); break; }
    }
    const COSTS = { improve: RULE('BASE_IMPROVE_RELATION_COST', 10), attache: ATTACHE.cost, justify: 50, guarantee: 25, pact: 25, join: 25, ask: 25, faction: 50 };
    // What the played country can do with another one: { id, name, cost, ready, why: reason when it is not, answer }
    function dealings(t) {
      const me = country(tag), c = country(t), out = [];
      if (t === tag || exists(t) === false) return out;
      const add = (id, name, stop = '', answer = null, cost = COSTS[id] || 0) => out.push({ id, name, cost, stop: stop || (cost > me.pp ? T('Politik Güç yetmiyor') : answer && answer.sum <= 0 ? T('Kabul etmez') : ''), answer });
      const lead = me.fac && W.fac[me.fac] && W.fac[me.fac].lead === tag;
      if ((me.rel || NONE).includes(t)) add('unimprove', T('İlişkileri geliştirmeyi bırak')); else if (!atWar(tag, t)) add('improve', T('İlişkileri geliştir (ayda {0})', signed(round2(monthlyLiking(tag, t)))), (c.op[tag] || NOTHING).n >= 100 ? T('Sana bakışı daha iyi olamaz') : '');
      for (const m of motions.values()) {  // it can be sent even when it will be turned down: that has effects too
        const state = motionState(m, tag, t), c = motionScope(tag, t);
        if (state !== null) out.push({ id: `motion:${m.id}`, name: m.name, tip: plain(text(`${m.id.toUpperCase()}_ACTION_DESC`)), cost: valueOf(m.cost, c) || 0, command: valueOf(m.command, c) || 0, answer: m.asks && !byHand(t) ? agreed(m, c) : null,
          stop: state === 'needs' ? T('Koşulu tutmuyor') : state === 'power' ? T('Politik Güç yetmiyor') : state === 'command' ? T('Komuta gücü yetmiyor') : '' });
      }
      if (atWar(tag, t)) { add('peace', T('Beyaz barış öner'), rivalOf(tag) === t ? T('İç savaş bir taraf kazanınca biter') : c.fac && W.fac[c.fac] && W.fac[c.fac].lead !== t && atWar(tag, W.fac[c.fac].lead) ? T('İttifakının lideri karar verir') : me.out ? T('Teslim oldun') : '', opinionOn('peace', t)); return out; }
      if (c.lord === tag) { add('free', T('Bağımsızlık ver')); return out; }
      if (!allied(tag, t)) {
        const own = W.just[tag];
        if (me.v[`wargoal@${t}`]) add('war', T('Savaş ilan et'), pact(tag, t) ? T('Saldırmazlık paktınız var') : me.lord ? T('Kuklasın') : '');
        else if (own && own.on === t) out.push({ id: 'stop', name: T('Gerekçeyi bırak ({0} gün kaldı)', own.at - W.day), cost: 0, stop: '', answer: null });
        else add('justify', T('Savaş gerekçesi hazırla ({0} gün)', justifyDays(tag, t)), own ? T('Başka bir gerekçe hazırlanıyor') : pact(tag, t) ? T('Saldırmazlık paktınız var') : me.lord ? T('Kuklasın') : mayDo(tag, 'can_not_declare_war') ? T('Kuralların savaş ilan etmene izin vermiyor') : mayDo(tag, 'can_declare_war_on_same_ideology') === false && me.gov === c.gov ? T('Kuralların aynı ideolojiye savaş açmana izin vermiyor')
          : calmLimit(tag, 'generate_wargoal_tension', t) !== null ? tooCalm(tag, 'generate_wargoal_tension', t) : natureOf(tag) === 'd' && !W.just[t] && !c.sin && W.threat < 50 ? T('Demokrasiler yalnızca saldırgan ülkelere gerekçe hazırlar') : '');
        if (me.v[`guarantee@${t}`]) add('unguard', T('Garantiyi kaldır')); else add('guarantee', T('Bağımsızlığını garanti et'), me.lord ? T('Kuklasın') : mayDo(tag, 'can_guarantee_other_ideologies') === false && me.gov !== c.gov ? T('Kuralların başka ideolojileri garanti etmene izin vermiyor') : tooCalm(tag, 'guarantee_tension'), null, Math.max(0, Math.round(COSTS.guarantee * (1 + mod(tag, 'guarantee_cost')))));
        if (me.v[`pact@${t}`] || c.v[`pact@${tag}`]) add('unpact', T('Saldırmazlık paktını boz')); else add('pact', T('Saldırmazlık paktı öner'), '', opinionOn('pact', t));
      }
      if (c.wars.length && !atWar(tag, t)) {
        const sent = guestsIn(t, tag), room = guestRoom(tag, t);
        if (warKnown) add('guests', T('Gönüllü gönder ({0} tümen)', room), mayDo(tag, 'can_send_volunteers') === false ? T('Kuralların gönüllü göndermene izin vermiyor') : me.wars.some(w => c.wars.includes(w)) ? T('Zaten birlikte savaşıyorsunuz') : tooCalm(tag, 'send_volunteers_tension') || (room ? '' : sent ? T('Daha fazla gönderilemez') : ownDivisions(tag) < guestLeast(tag) ? T('En az {0} tümenin olmalı', guestLeast(tag)) : T('Ülke gönüllü almak için çok küçük')));
        if (sent) add('guests-back', T('Gönüllüleri geri çağır ({0} tümen)', sent));
        if (!(W.att || NONE).some(x => x[0] === tag && x[1] === t)) add('attache', T('Ataşe gönder ({0} sivil fabrika)', ATTACHE.works));
      }
      if ((W.att || NONE).some(x => x[0] === tag && x[1] === t)) add('attache-back', T('Ataşeyi geri çağır'));
      if (!me.lord && !c.lord) {
        if (!c.fac && (!me.fac || lead)) add('join', me.fac ? T('İttifakına davet et') : T('İttifak kur'), !me.fac && mayDo(tag, 'can_create_factions') === false ? T('Kuralların ittifak kurmana izin vermiyor') : mayDo(t, 'can_join_factions') === false ? T('Kuralları ittifaka katılmasına izin vermiyor') : tooCalm(t, 'join_faction_tension'), opinionOn('join', t));
        if (c.fac && !me.fac) add('ask', T('İttifakına katıl: {0}', c.fac), mayDo(tag, 'can_join_factions') === false ? T('Kuralların ittifaka katılmana izin vermiyor') : tooCalm(tag, 'join_faction_tension'), opinionOn('ask', W.fac[c.fac] ? W.fac[c.fac].lead : t));
      }
      return out;
    }
    // For a scenario: undefined when there is no such action, null when it is not there for the two, else what stands in its way.
    function motionOf(id, to, t = tag) {
      const m = motions.get(id), state = m && motionState(m, t, to);
      return !m ? undefined : state === null ? null : { stop: state === 'needs' ? T('Koşulu tutmuyor') : state === 'power' ? T('Politik Güç yetmiyor') : state === 'command' ? T('Komuta gücü yetmiyor') : '', needs: undefined };
    }
    function deal(t, id) {
      const what = dealings(t).find(x => x.id === id), me = country(tag);
      if (!what || what.stop) return false;
      if (id.startsWith('motion:')) return sendMotion(id.slice(7), t);
      me.pp -= what.cost;
      if (id === 'justify') justify(tag, t);
      if (id === 'improve') me.rel = [...(me.rel || NONE), t];
      if (id === 'unimprove') me.rel = me.rel.filter(x => x !== t);
      if (id === 'stop') delete W.just[tag];
      if (id === 'guests') sendGuests(tag, t, guestRoom(tag, t));
      if (id === 'guests-back') recallGuests(tag, t);
      if (id === 'attache') { sendAttache(tag, t); note('war', T('{0}, {1} ülkesine ataşe gönderdi', countryName(tag), countryName(t))); }
      if (id === 'attache-back') recallAttache(tag, t);
      if (id === 'war') startWar(tag, t);
      if (id === 'peace') whitePeace(tag, t);
      if (id === 'guarantee') { me.v[`guarantee@${t}`] = 1; note('war', T('{0}, {1} ülkesinin bağımsızlığını garanti etti', countryName(tag), countryName(t))); onAction('on_guarantee', tag, t); }
      if (id === 'unguard') delete me.v[`guarantee@${t}`];
      if (id === 'pact') { me.v[`pact@${t}`] = country(t).v[`pact@${tag}`] = 1; note('war', T('Saldırmazlık paktı: {0} - {1}', countryName(tag), countryName(t))); }
      if (id === 'unpact') { delete me.v[`pact@${t}`]; delete country(t).v[`pact@${tag}`]; }
      if (id === 'join') { if (!me.fac) { found(tag, T('{0} İttifakı', countryName(tag))); soon('on_create_faction', tag, t); } enter(t, me.fac, true); }
      if (id === 'ask') enter(tag, country(t).fac);
      if (id === 'free') { setLord(t, ''); heed(); note('map', T('Bağımsız oldu: {0}', countryName(t))); }
      return true;
    }
    function reply(agreed) {
      const m = W.mail.shift();
      if (!m || !agreed || exists(m.from) === false) return;
      if (m.k === 'join' && country(m.from).fac && !country(tag).fac) enter(tag, country(m.from).fac, true);
      if (m.k === 'peace' && atWar(tag, m.from)) whitePeace(tag, m.from);
    }

    /* ----- the war as the page shows it */

    const stackView = (t, id, a) => ({ t, id, n: sizeOf(a), o: a.o, h: a.h, dig: Math.min(5, a.g), food: fed(t, id), manual: Boolean(a.m), d: a.d, rel: relationTo(t) });
    function relationTo(t) { const me = country(tag), x = peek(t); return t === tag ? 'mine' : me.wars.includes(t) ? 'enemy' : x && x.lord === tag ? 'subject' : me.lord && me.lord === t ? 'lord' : allied(tag, t) ? 'ally' : 'other'; }
    // Whose side a country is on, for its counters: seen by the player, or for who only watches the alliance that is at war.
    const partyOf = (t) => (!watched ? relationTo(t) : country(t).wars.length ? `@${blocOf(t)}` : 'other');
    // For the map: who stands where, who is on the way, where is fought.
    function armiesOnMap() {
      const stacks = [], marches = [], battles = [];
      for (const t in W.c) {
        const c = W.c[t], rel = partyOf(t);
        for (const id in c.arm) { const a = c.arm[id]; stacks.push({ t, id: Number(id), n: sizeOf(a), o: a.o, h: a.h, rel, m: a.m || 0 }); }
        for (const m of c.mov) marches.push({ t, from: m.from, to: m.to, n: sizeOf(m), left: m.at - W.day, take: m.take || 0, rel });
      }
      for (const id in W.bat) {
        const b = W.bat[id], places = Object.keys(b.from);
        let n = 0;  // the divisions on both sides
        for (const k of places) { const a = country(k.slice(0, 3)).arm[k.slice(4)]; if (a) n += sizeOf(a); }
        for (const [, a] of postedAt(Number(id))) n += sizeOf(a);
        battles.push({ id: Number(id), by: b.by, rel: partyOf(b.by), n, p: b.p ?? 0.5, from: places.map(k => Number(k.slice(4))), mine: myPart(Number(id), b) });
      }
      return { stacks, marches, battles };
    }
    const myPart = (id, b) => (Object.keys(b.from).some(k => k.startsWith(tag)) ? 'a' : country(tag).arm[id] ? 'd' : '');
    const attackOf = (t, id) => Object.keys(W.bat).map(Number).find(x => W.bat[x].from[`${t}@${id}`]);
    function warView() {
      const c = country(tag), side = sideOf(tag);
      let n = 0, o = 0, h = 0;
      for (const id in c.arm) { const a = c.arm[id], k = sizeOf(a); n += k; o += a.o * k; h += a.h * k; }
      const away = c.mov.reduce((x, m) => x + sizeOf(m), 0);
      return {
        known: warKnown, map: Boolean(ground), hand: Boolean(W.hand), live: Boolean(W.live), threat: W.threat, over: W.over || 0, out: Boolean(c.out), divisions: n + away, away, org: n ? o / n : 1, strength: n ? h / n : 1, dead: Math.round(c.dead || 0), score: c.sc || 0,
        lost: lostShare(tag), limit: limitOf(tag), sea: c.wars.length ? edge(tag, c.wars[0], 'sea') : 0, air: c.wars.length ? edge(tag, c.wars[0], 'air') : 0, fuel: fuelView(),
        enemies: c.wars.map(t => { const x = country(t), front = side.front.filter(f => f.foes.some(y => holder(y) === t)); return { tag: t, name: countryName(t), divisions: divisionsOf(t), lost: lostShare(t), limit: limitOf(t), out: Boolean(x.out), dead: Math.round(x.dead || 0), front: front.length, facing: front.reduce((k, f) => k + (c.arm[f.id] ? sizeOf(c.arm[f.id]) : 0), 0), stance: stance(t), taken: ownedBy(t).filter(id => side.with.has(holder(id))).length, states: ownedBy(t).length }; }),
        friends: [...side.with].filter(t => t !== tag).map(t => ({ tag: t, name: countryName(t), divisions: divisionsOf(t) })),
        battles: Object.keys(W.bat).map(Number).map(id => ({ id, name: stateName(id), p: W.bat[id].p ?? 0.5, mine: myPart(id, W.bat[id]), by: countryName(W.bat[id].by), of: countryName(holder(id)) })).filter(b => b.mine),
      };
    }
    // The troops in a state, and what the player can order there.
    function groundView(id) {
      const s = stateOf(id), c = country(tag), h = holder(id);
      if (!s || !warKnown) return null;
      if (checked !== W.day) muster();
      const enemy = atWar(tag, h), b = W.bat[id], out = { holder: h, holderName: h ? countryName(h) : '', occupied: h !== s.owner, terrain: ground ? terrainOf(id) : '', coast: coastal(id), worth: s.vp || 0, fort: s.b.bunker || 0, stacks: postedAt(id).map(([t, a]) => stackView(t, id, a)).map(x => ({ ...x, name: countryName(x.t), made: Object.entries(x.d).map(([k, n]) => `${n} ${k || T('tümen')}`).join(', ') })), battle: b ? { by: countryName(b.by), p: b.p ?? 0.5, days: W.day - b.d, mine: myPart(id, b) } : null, enemy };
      out.coming = c.mov.filter(m => m.to === id).map(m => ({ n: sizeOf(m), days: m.at - W.day }));
      if (enemy) {  // from where it can be attacked
        const from = [...neighbours(id), ...(ground && seaEdge(tag, h, id) > 0 ? seaTo(id) : NONE)].filter(x => c.arm[x]);
        out.from = [...new Set(from)].map(x => ({ id: x, name: stateName(x), n: sizeOf(c.arm[x]), sea: Boolean(ground) && !(nearTo.get(id) || NONE).includes(x), busy: attackOf(tag, x) || 0 }));
        const land = out.from.filter(x => !x.sea), use = land.length ? land : out.from;
        out.odds = use.length ? oddsOf(use.map(x => ({ t: tag, id: x.id, a: c.arm[x.id] })), defendersOf(id, tag), id) : 0;
      } else if (c.arm[id]) out.targets = neighbours(id).filter(x => atWar(tag, holder(x))).map(x => ({ id: x, name: stateName(x), odds: oddsOf([{ t: tag, id, a: c.arm[id] }], defendersOf(x, tag), x) }));
      return out;
    }
    // Orders of the player. Troops that were sent by hand stay where they are until they are given back.
    function sendTroops(from, to, n = 99) {
      const c = country(tag), h = holder(to);
      if (checked !== W.day) muster();
      if (!c.arm[from] || from === to || !friends(tag, h)) return 0;
      const side = sideOf(tag), a = side.root[from], b = side.root[to];
      if (ground && c.wars.length && a !== undefined && b !== undefined && a !== b && !(side.ports.has(a) && side.ports.has(b))) return 0;
      const old = attackOf(tag, from);
      if (old) callOff(old, `${tag}@${from}`);
      const days = march(tag, from, to, n);
      if (days) { c.mov[c.mov.length - 1].m = 1; pacts++; }
      return days;
    }
    function attackState(id, froms) {
      const v = groundView(id);
      if (!v || !v.enemy || !v.from.length) return false;
      const land = v.from.filter(x => !x.sea), list = (froms || (land.length ? land : v.from).map(x => x.id)).filter(x => v.from.some(y => y.id === x));
      for (const x of list) { const old = attackOf(tag, x); if (old && old !== id) callOff(old, `${tag}@${x}`); }
      const went = strikeAt(tag, id, list);
      if (went) pacts++;
      return went;
    }
    function haltAttack(id) { for (const k of Object.keys((W.bat[id] || { from: {} }).from)) if (k.startsWith(tag)) callOff(id, k); }
    function release(id) { const a = country(tag).arm[id]; if (a) delete a.m; }

    // The peace table as the player sees it. Prices are those before anything is taken.
    function peaceView() {
      const d = W.deal;
      if (!d) return null;
      const near = new Set(ground ? ownedBy(tag).flatMap(id => nearTo.get(id) || NONE) : NONE);
      return {
        points: (d.w.find(x => x[0] === tag) || [0, 0])[1], others: d.w.filter(x => x[0] !== tag).map(([t, n]) => ({ tag: t, name: countryName(t), points: n })),
        losers: d.l.filter(t => ownedBy(t).length).map(t => ({
          tag: t, name: countryName(t), gov: country(t).gov, whole: wholePrice(t, tag), puppet: restCost('puppet', t, tag), change: restCost('force_government', t, tag), same: country(t).gov === country(tag).gov,
          states: ownedBy(t).map(id => ({ id, name: stateName(id), price: stateCost(id, tag), core: stateOf(id).cores.includes(tag), claim: (stateOf(id).clm || NONE).includes(tag), near: near.has(id), worth: stateOf(id).vp || 0 })).sort((a, b) => b.core - a.core || b.near - a.near || a.price - b.price),
        })),
      };
    }
    // What the terms cost: { TAG: { take: [states], puppet, gov } }
    function peaceCost(terms) {
      let sum = 0;
      for (const t in terms) {
        const { take = NONE, puppet, gov } = terms[t], gone = new Set(take);
        for (const id of gone) sum += stateCost(id, tag);
        if (puppet || gov) sum += restCost(puppet ? 'puppet' : 'force_government', t, tag, gone);
      }
      return sum;
    }

    /* ----- research */

    const TECH_DAYS = RULE('BASE_TECH_COST', 100), SAVED_DAYS = RULE('BASE_RESEARCH_POINTS_SAVED', 30), AHEAD = RULE('BASE_YEAR_AHEAD_PENALTY_FACTOR', 2);  // days for a cost of 1 at normal speed; days an empty slot saves
    const docs = new Map(Object.entries(play.techs || {}).filter(x => x[1].doc)), techs = new Map(Object.entries(play.techs || {}).filter(x => !x[1].doc));  // doctrines cost experience, not time
    const before = new Map();
    for (const [id, t] of [...techs, ...docs]) for (const to of [...(t.to || []), ...(t.subs || [])]) (before.get(to) || before.set(to, []).get(to)).push(id);
    const techAllowed = once(id => { const t = techs.get(id); return conditions([...parse(t.allow || ''), ...parse(t.allow_branch || '')]); });
    const yearNow = () => W.day / 365;
    const techAhead = (t) => Math.max(0, (t.year || 0) - yearNow());
    const listed = (all) => [...all].map(([id, t], at) => ({ id, at, from: before.get(id) || null, needs: t.needs || NONE, xor: t.xor || NONE }));
    const docList = listed(docs), docAllowed = once(id => { const t = docs.get(id); return conditions([...parse(t.allow || ''), ...parse(t.allow_branch || '')]); });
    const techList = listed(techs), techAt = new Map(techList.map(t => [t.id, t]));
    const waiting = new Map();  // technology -> those that wait for it
    for (const t of techList) for (const p of new Set([...(t.from || []), ...t.needs])) (waiting.get(p) || waiting.set(p, []).get(p)).push(t);
    const within = (t, tech) => !tech[t.id] && (!t.from || t.from.some(p => tech[p])) && t.needs.every(p => tech[p]) && !t.xor.some(p => tech[p]);
    // One more is known: only what waited for it can be new.
    function addTech(t, id) {
      const { tech } = country(t);
      if (tech[id]) return;
      tech[id] = 1;
      mights.delete(t);
      if (techSums.has(t)) countTech(techSums.get(t), id);
      touch(t);
      if (t !== tag) return;
      onOffer = null;
      if (!techFrontier) return;
      const next = new Set(techFrontier);
      for (const w of waiting.get(id) || NONE) next.add(w.id);
      techFrontier = [...next].map(k => techAt.get(k)).filter(w => within(w, tech)).sort((a, b) => a.at - b.at).map(w => w.id);
    }
    function researchable(x = self()) {
      const { tech, lab } = country(tag);
      if (!techFrontier) techFrontier = techList.filter(t => within(t, tech)).map(t => t.id);
      return techFrontier.filter(id => !lab.some(l => l.t === id) && techAllowed(id)(x) !== false);
    }
    const bonusFor = (id) => {
      if (!country(tag).bon.length) return null;
      const t = techs.get(id), cats = t.cats || [];
      let best = null;
      for (const b of country(tag).bon) if ((b.techs.includes(id) || b.cats.some(x => cats.includes(x) || x === t.folder)) && (!best || b.b + b.a > best.b + best.a)) best = b;
      return best;
    };
    const techKeys = new Map([...techs.values()].map(t => [t, (t.cats || []).map(x => `research@${x}`)]));
    /* Groups that share what they know: every other member that has a technology makes it quicker to study. */
    const clubOf = once((id) => { const ast = parse((play.sharing || NOTHING)[id]); return { id, name: get(ast, 'name', id), more: Number(get(ast, 'research_sharing_per_country_bonus', '0')) || 0, cats: words(get(ast, 'categories', [])), may: conditions(get(ast, 'available', [])) }; });
    const inClub = (x, id) => (country(x).grp || NONE).includes(id) && clubOf(id).may(self(x)) !== false;
    const membersOf = (id) => Object.keys(W.c).filter(x => (W.c[x].grp || NONE).length && inClub(x, id));
    const techIds = new Map([...techs].map(([id, t]) => [t, id]));
    const clubGain = (t, id) => Math.max(0, clubOf(id).more + ((W.shr || NOTHING)[id] || 0) + mod(t, 'research_sharing_per_country_bonus')) * Math.max(0, 1 + mod(t, 'research_sharing_per_country_bonus_factor'));
    function together(t, x) {
      const { grp } = country(t);
      if (!grp || !grp.length) return 0;
      let sum = 0;
      for (const id of grp) {
        const { cats } = clubOf(id);
        if ((cats.length && !cats.some(k => k === x.folder || (x.cats || NONE).includes(k))) || !inClub(t, id)) continue;
        for (const o of membersOf(id)) if (o !== t && (country(o).tech || NOTHING)[techIds.get(x)]) sum += clubGain(t, id);
      }
      return sum;
    }
    const speeds = new Map();
    let speedsOf = null;
    function techSpeed(t, bonus = 0) {
      const m = modifiersOf(tag);
      if (m !== speedsOf) { speedsOf = m; speeds.clear(); }  // new modifiers are a new object
      let base = speeds.get(t);
      if (base === undefined) {
        base = 0;
        for (const k of techKeys.get(t)) base += m[k] || 0;
        speeds.set(t, base += 1 + (m.research_speed_factor || 0));
      }
      return Math.max(0.1, base + bonus + together(tag, t));
    }
    const techNeed = (t) => (t.cost || 1) * TECH_DAYS;
    // Every year ahead of its time makes a technology 200 % slower; the penalty shrinks as time goes by.
    const techStep = (t, slot) => techSpeed(t, slot.b + studyHelp(slot)) / (1 + AHEAD * Math.max(0, techAhead(t) - (slot.a || 0)));
    // Counting stops at `enough` days.
    function techDays(id, slot = {}, enough = 5000) {
      const t = techs.get(id);
      let left = techNeed(t) - (slot.p || 0) - (slot.f || 0), days = 0, ahead = Math.max(0, techAhead(t) - (slot.a || 0));
      const speed = techSpeed(t, (slot.b || 0) + studyHelp(slot));
      while (left > 0 && days < enough) {
        if (ahead <= 0) return days + Math.ceil(left / speed - 1e-9);
        left -= speed / (1 + AHEAD * ahead); ahead -= 1 / 365; days++;
      }
      return days;
    }
    function fillLab() { const c = country(tag); while (c.lab.length < c.slots) c.lab.push({ t: '', f: 0 }); if (c.lab.length > c.slots) c.lab.length = Math.max(0, c.slots); return c.lab; }
    function research(id, at) {
      const lab = fillLab(), slot = at === undefined ? lab.find(l => !l.t) : lab[at];
      if (!slot || !techs.has(id) || !researchable().includes(id)) return false;
      const b = bonusFor(id), { bon } = country(tag);
      if (slot.t) stopResearch(lab.indexOf(slot));
      const free = lab[lab.indexOf(slot)].f || 0;
      if (b && --b.n <= 0) bon.splice(bon.indexOf(b), 1);
      lab[lab.indexOf(slot)] = { t: id, p: free * techSpeed(techs.get(id), b ? b.b : 0), b: b ? b.b : 0, a: b ? b.a : 0, f: 0 };
      return true;
    }
    function stopResearch(at) { const { lab } = country(tag), { m } = lab[at] || NOTHING; if (lab[at]) lab[at] = { t: '', f: 0 }; if (m && orgsOf(tag).includes(m)) orgOf(m).on.on_tech_research_cancelled(orgScope(tag, m)); }
    function learn(t, id) {
      const x = techs.get(id);
      addTech(t, id);
      if (x && x.on_research_complete) effects(parse(x.on_research_complete))(self(t));
    }
    function studyDay() {
      for (const [i, slot] of fillLab().entries()) {
        if (!slot.t) { slot.f = Math.min(SAVED_DAYS, (slot.f || 0) + 1); continue; }
        const t = techs.get(slot.t);
        slot.p += W.easy.tech ? 1e9 : techStep(t, slot);
        if (slot.p < techNeed(t) - 1e-9) continue;
        country(tag).lab[i] = { t: '', f: 0 };
        if (slot.m && orgsOf(tag).includes(slot.m)) { fund(tag, slot.m, techNeed(t) * ESTIMATE.fromStudy * orgStat(tag, slot.m, 'funds_gain_factor')); orgOf(slot.m).on.on_tech_research_completed(orgScope(tag, slot.m)); }
        learn(tag, slot.t);
        note('tech', T('Araştırıldı: {0}', plain(text(slot.t) || slot.t)));
        stops.push({ kind: 'tech', id: slot.t });
      }
    }
    function planResearch() {
      for (const slot of fillLab()) {
        if (slot.t) continue;
        const open = researchable();
        if (!open.length) return;
        let best = '', top = Infinity;
        for (const id of open) { const b = bonusFor(id), luck = 0.8 + 0.4 * random(), days = techDays(id, b ? { b: b.b, a: b.a } : {}, Math.min(5000, top / luck + 1)) * luck; if (days < top) { top = days; best = id; } }
        research(best);
      }
    }

    /* ----- balance of power */

    const staticNumbers = once(id => numbers(parse((play.statics || {})[id] || '')));
    const bops = new Map();
    for (const [id, body] of Object.entries(play.bops || {})) {
      const ast = parse(body);
      const range = (side) => (e) => ({ id: get(e.v, 'id', ''), side, min: Number(get(e.v, 'min', '0')), max: Number(get(e.v, 'max', '0')), numbers: inBlocks(e.v), ast: e.v, on: effects(get(e.v, 'on_activate', [])), off: effects(get(e.v, 'on_deactivate', [])) });
      bops.set(id, {
        id, start: Number(get(ast, 'initial_value', '0')) || 0, left: get(ast, 'left_side', ''), right: get(ast, 'right_side', ''), cat: get(ast, 'decision_category', ''),
        sides: Object.fromEntries(all(ast, 'side').map(e => [get(e.v, 'id', ''), get(e.v, 'icon', '')])),
        ranges: [...all(ast, 'range').map(range('')), ...all(ast, 'side').flatMap(s => all(s.v, 'range').map(range(get(s.v, 'id', ''))))].sort((a, b) => a.min - b.min),
      });
    }
    const rangeOf = (id, v) => { const b = bops.get(id); return b && (b.ranges.find(r => v >= r.min && v < r.max) || (v >= 1 ? b.ranges[b.ranges.length - 1] : b.ranges[0])); };
    function setBalance(t, id, v) {
      const c = country(t), b = c.bop[id];
      if (!b) return;
      const old = rangeOf(id, b.v), now = rangeOf(id, v);
      b.v = clamp(v, -1, 1);
      if (old === now) return;
      touch(t);
      if (old) old.off(self(t));
      if (now) { now.on(self(t)); if (t === tag) note('bop', T('Güç dengesi: {0}', plain(text(now.id) || now.id))); }
    }

    /* ----- windows that the mod adds itself (scripted GUI) */

    // Interface files write their keys in any case.
    const field = (ast, ...names) => { if (isList(ast)) for (const e of ast) if (names.includes(e.k.toLowerCase())) return e.v; return undefined; };
    // A length as [share of the parent in percent, pixels].
    function measure(v, size) {
      if (typeof v !== 'string') return null;
      if (v.includes('%')) return [parseFloat(v) || 0, 0];
      const n = parseFloat(v) || 0;
      return size && n < 0 ? [100, n] : [0, n];
    }
    const PARTS = { containerwindowtype: 'box', windowtype: 'box', icontype: 'icon', background: 'icon', instanttextboxtype: 'text', textboxtype: 'text', buttontype: 'button', guibuttontype: 'button', checkboxtype: 'button', gridboxtype: 'grid', listboxtype: 'grid', smoothlistboxtype: 'grid' };
    const CLICKS = { left: ['click'], right: ['right_click'], shift: ['shift_click', 'click'], control: ['control_click', 'click'], alt: ['alt_click', 'click'] };
    const isBar = (v) => /scrollbar/.test(v);
    const pictures = play.pictures || {};

    function makePart(kind, ast, g, level = 0) {
      const name = field(ast, 'name') || '', at = field(ast, 'position'), size = field(ast, 'size');
      const node = {
        kind, name, x: measure(field(at, 'x')), y: measure(field(at, 'y')), w: measure(field(size, 'width', 'x') ?? field(ast, 'maxwidth'), true), h: measure(field(size, 'height', 'y') ?? field(ast, 'maxheight'), true),
        at: String(field(ast, 'orientation') || 'upper_left').toLowerCase(), origo: String(field(ast, 'origo') || 'upper_left').toLowerCase(), middle: field(ast, 'centerposition') === 'yes', scale: Number(field(ast, 'scale')) || 1,
        sprite: field(ast, 'spritetype', 'quadtexturesprite'), frame: Number(field(ast, 'frame')) || 1, text: field(ast, 'text', 'buttontext'), font: field(ast, 'font', 'buttonfont') || '', align: String(field(ast, 'format') || '').toLowerCase(), valign: String(field(ast, 'vertical_alignment') || '').toLowerCase(),
        tip: field(ast, 'pdx_tooltip') || '', clip: field(ast, 'clipping') === 'yes', scroll: Boolean(field(ast, 'verticalscrollbar') || field(ast, 'horizontalscrollbar')), kids: [], shown: name ? g.test(`${name}_visible`) : null, ready: null, clicks: null, list: null, set: name ? g.properties[name] : undefined,
      };
      if (kind === 'button' || (name && g.effects[`${name}_click`])) {
        node.ready = g.test(`${name}_click_enabled`);
        node.clicks = Object.keys(CLICKS).filter(c => g.effects[`${name}_${CLICKS[c][0]}`]);
      }
      if (kind === 'grid') {
        const l = g.lists[name], slot = field(ast, 'slotsize', 'slot_size'), wide = field(slot, 'width', 'x'), high = field(slot, 'height', 'y'), across = Number(field(ast, 'max_slots_horizontal'));
        node.slot = [parseFloat(wide) || 0, parseFloat(high) || 0];
        node.across = across || (node.w && node.w[1] && node.slot[0] ? Math.max(1, Math.floor(node.w[1] / node.slot[0])) : 1);
        if (l && level < 4) {
          const entry = (play.windows || {})[get(l, 'entry_container', '')];
          node.list = { items: get(l, 'array', ''), value: get(l, 'value', 'v'), index: get(l, 'index', 'i'), into: get(l, 'change_scope') === 'yes', entry: entry === undefined ? null : makePart('box', parse(entry), g, level + 1) };
          if (!node.list.entry) problem(T('Liste penceresi bulunamadı: {0}', get(l, 'entry_container', '')));
        }
      }
      if (isList(ast)) for (const e of ast) {
        const k = e.k.toLowerCase();
        if (!isList(e.v)) continue;
        if (PARTS[k]) node.kids.push(makePart(PARTS[k], e.v, g, level));
        else if (k.endsWith('type') && !isBar(k)) g.skipped.add(e.k);
        if (k === 'background') Object.assign(node.kids[node.kids.length - 1], { back: true });
      }
      return node;
    }
    const guis = new Map();
    for (const [id, body] of Object.entries(play.guis || {})) {
      const ast = parse(body), blocks = (k) => Object.fromEntries((get(ast, k, []) || []).filter(e => e.k && isList(e.v)).map(e => [e.k, e.v]));
      const tests = blocks('triggers'), g = {
        id, ast, window: get(ast, 'window_name', ''), context: get(ast, 'context_type', ''), shown: conditions(get(ast, 'visible', [])), tests, effects: blocks('effects'), properties: blocks('properties'), lists: blocks('dynamic_lists'), skipped: new Set(), root: null,
        test: once(name => (tests[name] ? conditions(tests[name]) : null)),
      };
      guis.set(id, g);
    }
    const guiRoot = (g) => { if (!g.root) g.root = makePart('box', parse(play.windows[g.window]), g); return g.root; };
    let live = null;  // the window being drawn: { g, parts: key -> [part, scope] }
    const tipOf = (name, c) => {
      const g = live && live.g;
      if (!g) return '';
      const flat = (list, level = 0) => list.flatMap(x => [`${'  '.repeat(level)}${x.t}`, ...flat(x.kids || [], level + 1)]);
      if (g.effects[name]) return flat(describe(g.effects[name], c)).join('\n');
      return g.tests[name] ? judge(g.tests[name], c).map(x => `${x.ok === false ? '\u2717' : x.ok ? '\u2713' : '?'} ${x.t}`).join('\n') : '';
    };
    const words2 = (key, c) => (key === undefined ? '' : loc[key] === undefined ? fill(String(key), c) : text(key, c));

    function drawPart(node, c, path) {
      if (node.shown && node.shown(c) === false) return null;
      const key = `${path}/${node.name}`, out = { key, kind: node.kind, x: node.x, y: node.y, w: node.w, h: node.h, at: node.at, origo: node.origo, middle: node.middle, scale: node.scale, back: node.back, clip: node.clip, scroll: node.scroll };
      let { sprite, frame } = node;
      if (node.set) {
        const s = node.set, own = (k) => { const v = get(s, k); return v === undefined ? undefined : valueOf(number(v), c) ?? undefined; };
        const image = get(s, 'image');
        if (image !== undefined) sprite = plain(fill(image, c)) || sprite;
        frame = own('frame') ?? frame;
        if (find(s, 'x')) out.x = [0, own('x') || 0];
        if (find(s, 'y')) out.y = [0, own('y') || 0];
      }
      if (sprite) { out.pic = pictures[sprite] || null; out.sprite = sprite; out.frame = frame; }
      const said = words2(node.text, c);
      if (said) { out.text = said; out.font = node.font; out.align = node.align; out.valign = node.valign; }
      if (node.clicks) { out.clicks = node.clicks; out.off = Boolean(node.ready && node.ready(c) === false); }
      if (node.clicks || node.tip) { live.parts.set(key, [node, c]); out.tip = Boolean(node.tip) || Boolean(node.ready); }
      if (node.list && node.list.entry) {
        const l = node.list, items = listOf(place(l.items), c);
        Object.assign(out, { slot: node.slot, across: node.across });
        out.kids = items.slice(0, 300).map((x, i) => {
          const inner = l.into && scopeOf(x) !== undefined ? into(c, scopeOf(x)) : new Ctx(c.s, c.r, c.f, c.p, c.more);
          inner.t = { ...c.t, [l.value]: x, [l.index]: i };
          return drawPart(l.entry, inner, `${key}#${i}`);
        }).filter(Boolean);
        return out;
      }
      if (node.kids.length) out.kids = node.kids.map((k, i) => drawPart(k, c, k.name ? key : `${key}.${i}`)).filter(Boolean);
      return out;
    }
    const scopeOf = (x) => (typeof x === 'number' ? (stateOf(x) ? x : undefined) : typeof x === 'string' && (isTag(x) || x.length > 6) ? x : undefined);
    // Whose window it is: `by` plays, and a window about another country or a state names it, as in some_window@49.
    const ABOUT = { selected_country_context: /^[A-Z][A-Z0-9]{2}$/, selected_state_context: /^\d+$/ };
    function windowAt(id, by = tag) {
      const [name, on] = String(id).split('@'), g = guis.get(name), about = g && ABOUT[g.context];
      if (!g || (play.windows || {})[g.window] === undefined || (about ? !about.test(on || '') || (about === ABOUT.selected_state_context && !stateOf(Number(on))) : on !== undefined)) return null;
      const c = !about ? self(by) : into(self(by), about === ABOUT.selected_state_context ? Number(on) : on);
      return g.shown(c) === false ? null : { g, c };
    }
    function drawWindow(id, by = tag) {
      const w = windowAt(id, by);
      if (!w) return null;
      live = { g: w.g, parts: new Map() };
      return { id, name: windowName(w.g, by), root: drawPart(guiRoot(w.g), w.c, ''), skipped: [...w.g.skipped] };
    }
    // How a button is called in a scenario: by its name, unless several have it.
    const buttonCalled = (id, key, by = tag) => { if (!drawWindow(id, by)) return key; const [node] = live.parts.get(key) || [], same = node ? [...live.parts.values()].filter(([x]) => x.name === node.name).length : 0; return same === 1 ? node.name : key; };
    function clickWindow(id, key, how = 'left', by = tag) {
      if (!drawWindow(id, by)) return false;
      const [node, c] = live.parts.get(key) || [...live.parts.values()].find(([x]) => x.name === key) || [], name = node && (CLICKS[how] || CLICKS.left).map(x => `${node.name}_${x}`).find(n => live.g.effects[n]);
      if (!name || (node.ready && node.ready(c) === false)) return false;
      W.hist2.push([W.day, 'w', `${id}|${key}`]);
      effects(live.g.effects[name])(c);
      return true;
    }
    // A window has no name of its own: its heading, or else what its only button says, or the name of its script.
    function windowName(g, by = tag) {
      let head;
      const said = [], buttons = (n) => { if (n.kind === 'button') said.push(n.text || n.tip || ''); n.kids.forEach(buttons); };
      const look = (n) => { if (head === undefined && n.kind === 'text' && n.text && /title|header|heading|caption/i.test(n.name)) head = n.text; if (head === undefined) n.kids.forEach(look); };
      look(guiRoot(g));
      if (head === undefined) { buttons(guiRoot(g)); if (said.length === 1) [head] = said; }
      return plain(words2(head, self(by))).split('\n')[0].slice(0, 60) || text(g.id) || g.id.replace(/_/g, ' ');
    }

    /* ----- a day */

    const drifts = ideologies.map(g => [g, `${g}_drift`]);
    // to: the country it happens to (ROOT), from: the other one (FROM), more: what else it is about (FROM.FROM)
    let telling = 0, told2 = 0;  // how deep, and how many in one go
    function onAction(name, to = tag, from = to, more = undefined, vars = undefined) {
      const list = calls.get(name);
      if (!list || !W.running) return;
      if (!telling) told2 = 0;
      if (telling > 25 || ++told2 > 3000) { problem(T('Birbirini durmadan çağırıyor: {0}', name)); return; }
      telling++;
      try {
        if (trail === null) hearIt(name, list, to, from, more, vars);
        else if (!OFTEN.test(name)) record('hook', name, to, () => hearIt(name, list, to, from, more, vars));
        else {  // each day anew: written down only on request, or as far as it concerns what is watched
          const before = hushed;
          hushed = name;
          const full2 = trail.hooks && to === trail.who;
          try { if (rec === null && (full2 || readers.length)) record('hook', name, to, () => hearIt(name, list, to, from, more, vars), { light: full2 ? 0 : 1 }); else hearIt(name, list, to, from, more, vars); } finally { hushed = before; }
        }
      } finally { telling--; }
    }
    function hearIt(name, list, to, from, more, vars) {
      const x = to === tag && from === tag && !more ? self() : new Ctx(to, to, from, null, more);
      if (vars) Object.assign(x.t, vars);
      for (const body of list) for (const e of parse(body)) {
        if (e.k === 'effect') effects(e.v)(x);
        else if (e.k === 'random_events' && isList(e.v)) {
          // One from outside the mod keeps its share, so that the others come as often as they should.
          const open = (id) => { const d = eventOf(id); return d ? d.when(x) !== false : outside.has(id); };
          const items = e.v.filter(y => y.k && !isList(y.v)), i = pick(items.map(y => (y.v === '0' || open(y.v) ? Number(y.k) : 0)));
          if (i >= 0 && items[i].v !== '0') fire({ id: items[i].v, to, from, ...(more ? { more } : {}) });
        }
      }
    }

    const [daily, weekly, monthly] = ['daily', 'weekly', 'monthly'].map(k => [`on_${k}`, `on_${k}_${tag}`]);

    /* every other country, where all of them play: their focuses and what they have under way each day, all the rest once a
       week. Every country has its own day of the week for that, and its own week of the month. */
    const turnOf = once(t => hashOf(t) % 84 + 1);
    const each = calls.has('on_daily'), eachOf = once(t => (calls.has(`on_daily_${t}`) ? 1 : 2));
    function othersDay() {
      for (const t of living()) {
        const c = country(t);
        if (t === tag || c.gone) continue;
        const m = ownMind(t), k = W.day + turnOf(t);
        if (m.focus && ++m.focus.p >= m.focus.need) {
          const f = groveOf(t).byId.get(m.focus.id);
          const ok = f && (f.goesOn || f.ready(self(t)) !== false);
          if (f && !ok && !f.cancels) m.focus.p = m.focus.need - 1;  // it waits until its conditions hold again
          else {
            if (ok) finish(f, 'done', t);
            m.focus = null;
            takeFocus(t);
          }
        }
        followUp(t);
        if (each) onAction('on_daily', t);
        if (eachOf(t) === 1) onAction(`on_daily_${t}`, t);
        if (k % 7 === 0 && !c.gone) week(t, c, m, k / 7);
      }
    }
    const commandGain = (t) => ((armyKnown ? COMMAND_GAIN : 0) + mod(t, 'command_power_gain')) * Math.max(0, 1 + mod(t, 'command_power_gain_mult'));
    const mostCommand = (t) => Math.max(0, (200 + mod(t, 'max_command_power')) * (1 + mod(t, 'max_command_power_mult')));
    // What a country gains or loses every week.
    function weekPasses(c, m, t) {
      if (m.stability_weekly) c.st = clamp(c.st + m.stability_weekly * (1 + (m.stability_weekly_factor || 0)), 0, 1);
      if (m.war_support_weekly) c.ws = clamp(c.ws + m.war_support_weekly * (1 + (m.war_support_weekly_factor || 0)), 0, 1);
      if (m.weekly_manpower) c.mp += Math.round(m.weekly_manpower);
      if (statesKnown) c.grow = Math.round(((c.grow || 0) + GROWTH * Math.max(0, 1 + (m.monthly_population || 0))) * 1e7) / 1e7;
      if (c.lord) freedomWeek(t, c, m);
      if (c.host && m.exiled_government_weekly_manpower) c.mp += Math.round(m.exiled_government_weekly_manpower);
      if (c.host && m.legitimacy_daily) c.leg = clamp((c.leg || 0) + 7 * m.legitimacy_daily * (1 + (m.legitimacy_gain_factor || 0)), 0, 100);
    }
    // Dependencies grow more independent by themselves: by their own modifiers, and by those of their overlord.
    function freedomWeek(t, c, m) {
      const over = modifiersOf(c.lord), by = (m.autonomy_gain || 0) + (over.subjects_autonomy_gain || 0) + (m.autonomy_gain_trade ? m.autonomy_gain_trade * Math.max(0, 1 + (m.autonomy_gain_trade_factor || 0)) : 0) + (m.autonomy_gain_warscore && c.wars.length ? m.autonomy_gain_warscore * Math.max(0, 1 + (m.autonomy_gain_warscore_factor || 0)) : 0);
      if (by) freer(t, 7 * by * Math.max(0, 1 + (m.autonomy_gain_global_factor || 0)) / FREEDOM_POINTS);
    }
    const takeFocus = (t) => { const f = chooseFocus(t); if (f) begin(f.id, t); else if (palettes.length && !mindOf(t).steady) chooseSteady(t); };
    function week(t, c, m, n) {
      const x = self(t), g = groveOf(t), drift = modifiersOf(t);
      if (n % 4 === 1 && !m.laws) { m.laws = 1; startLaws(t); }
      c.pp = clamp(c.pp + politicalPower(t).daily * 7, -1000, 2000);
      c.cp = clamp(c.cp + commandGain(t) * 7, 0, mostCommand(t));
      for (const [i, key] of drifts) if (drift[key]) shiftSupport(c, i, drift[key] * 7);
      weekPasses(c, drift, t);
      if (leaving || Object.keys(c.roles).length) for (const id in c.ideas) { const i = ideaOf(id); if (i && i.leaves && i.leaves(x) === true) dropIdea(t, id); }
      if (n % 4 === 1 && g.branches.length) findHidden(t);
      if (m.focus) { const f = g.byId.get(m.focus.id); if (!f || (f.cancels && !f.goesOn && f.ready !== yes && f.ready(x) === false)) m.focus = null; }
      if (g.skippable) for (const f of reachable(t)) if (f.bypass && f.autoBypass && !toCome(t, f) && skips(f, x, t)) finish(f, 'bypassed', t);
      if (m.steady) { const s = steadies.get(m.steady); if (!s || barred(s, t) || s.ready(x) === false) carryOn('', t); }
      if (!m.focus && !c.out) takeFocus(t);
      if (c.que.length) construct(c, t, 7);
      planBuilding(t);
      if (starters.length || seekingStarters) startMissions(t, startersOf(t));
      if (n % 2 === 0 && (decisions.size || seekers.size)) decide(t);
      if (n % 4 === 2) govern(t);
      if (n % 3 === 0) happen(t, naturalOf(t), 21);
      onAction('on_weekly', t); onAction(`on_weekly_${t}`, t);
      if (n % 4 === 3) { onAction('on_monthly', t); onAction(`on_monthly_${t}`, t); }
    }
    const startersOf = (t) => usableDecisions(t).filter(starting);
    // In the quiet world only the countries of other players go on: with their power, their decisions and what the mod does every day.
    function playersDay() {
      for (const t of W.men) {
        const c = country(t);
        if (c.gone) continue;
        c.pp = clamp(c.pp + politicalPower(t).daily, -1000, 2000);
        followUp(t);
        if (starters.length || seekingStarters) startMissions(t, startersOf(t));
        for (const [k, due] of [['daily', true], ['weekly', W.day % 7 === 0], ['monthly', dateOf(W.day)[2] === 1]]) if (due) { onAction(`on_${k}`, t); onAction(`on_${k}_${t}`, t); }
      }
    }
    // Events that fire by themselves, looked at every `days` days.
    function happen(t, list, days) {
      for (const id of list) {
        const e = eventOf(id);
        if ((e.once && W.fired[id]) || !e.mean) continue;
        const c = self(t);
        if (e.when(c) !== true) continue;
        const mean = Math.max(1, e.mean(c));
        if (random() < 1 - Math.pow(2, -days / mean)) fire({ id, to: t, from: t });
      }
    }

    // Modifiers with a condition are looked at once a day, and after what somebody types.
    const freshen = () => {
      if (!anyAlive) return;
      for (const t in W.c) {
        let old = false;
        for (const id in W.c[t].dyn) if (alive(id)) { old = true; break; }
        if (!old && moody) {  // counted again only where an answer has changed since; what is not counted yet is counted now, so that a loaded game does the same
          const now = spiritsHold(t);
          if (now !== null) old = moods.get(t) !== now || !modifiers.has(t);
        }
        if (old) { touch(t); if (moody) modifiersOf(t); }
      }
      stir();
    };
    function spiritsHold(t) {  // which of its conditional spirits hold, as text; null: it has none
      let said = null;
      const c = W.c[t];
      for (const id in c.ideas) { const i = ideaOf(id); if (i && i.when) said = `${said || ''}${id}${i.when(self(t)) === false ? '-' : '+'}`; }
      return said;
    }
    const moody = Object.values(play.ideas || {}).some(i => /\bdo_effect\b/.test(i.body));  // spirits that count only while a condition holds
    const anyAlive = moody || Object.keys(play.dynamic || {}).some(alive), removable = Object.keys(play.dynamic || {}).some(id => terms(id).off);
    // Dynamic modifiers go when their own condition says so.
    function leaveModifiers() {
      for (const t in W.c) for (const id in W.c[t].dyn) { const { off } = terms(id); if (off && off(self(t)) === true) { delete W.c[t].dyn[id]; touch(t); } }
      for (const id in W.s) for (const m in W.s[id].dyn || NOTHING) { const { off } = terms(m), n = Number(id); if (off && off(new Ctx(n, n, W.s[id].owner, null)) === true) { const w = writeState(n); w.dyn = { ...w.dyn }; delete w.dyn[m]; changed(w); } }
    }
    function day() {
      if (W.over) return;
      passDay();
      if (trail !== null) endOfDay();
    }
    function passDay() {
      const me = country(tag);
      if (W.deal && (W.ai || W.day > W.deal.d + 30)) settle(W.deal, null);
      W.day++;
      W.hour = 0;
      if (W.later) heed();
      freshen();
      const end = W.day * 24 + 24;
      while (W.q.length && W.q[0].at < end) { const job = W.q.shift(); W.hour = Math.max(0, job.at - W.day * 24); fire(job); }
      W.hour = 0;
      if (removable) leaveModifiers();
      repairs();
      occupation();
      if (watched) {
        if (W.day >= W.due) expire();
        warDay();
        if (W.bw && W.bw.length) borderWarDay();
        if (W.vol || W.att || W.agents) abroadDay();
        worldDay();
        othersDay();
        return;
      }
      const { easy } = W;
      if (easy.free) plenty(me);
      me.pp = clamp(me.pp + politicalPower(tag).daily, -1000, 2000);
      me.cp = clamp(me.cp + commandGain(tag), 0, mostCommand(tag));
      const drift = modifiersOf(tag);
      if (me.rel && me.rel.length) talkDay(tag);
      fewer();
      fuelDay(tag, me, W.day % 3 === 0 || !me.fu);
      if (docs.size) {
        for (let k = 0; k < 3; k++) { const n = (k === 0 && armyKnown ? 0.05 : 0.03) + (me.drill[k] && (!me.fu || me.fu[0] > 0) ? DRILL_GAIN * (k === 2 ? Math.max(0, 1 + (drift.air_training_xp_gain_factor || 0)) : 1) : 0) + (drift[`experience_gain_${FIELDS[k]}`] || 0); learnFrom(tag, k, n); }
        if (W.day % 7 === 3 && (W.ai || W.auto.doctrine)) { planDrill(me); planDoctrines(tag); }
      }
      for (const [g, key] of drifts) if (drift[key]) shiftSupport(me, g, drift[key]);
      if (W.day % 7 === 0) weekPasses(me, drift, tag);
      if (W.day >= W.due) expire();
      if (me.que.length) (easy.build ? finishWorks : construct)(me, tag);
      if (techs.size) studyDay();
      if (me.lines.length) makeDay(me);
      if (haveProjects || me.spj) projectDay(tag);
      if (me.spy) agencyDay(tag);
      if (W.day % 7 === 2) pactDay();
      if ((W.auto.org || W.ai) && W.day % 7 === 5) tend();
      if (W.vol || W.att || W.agents) abroadDay();
      if (me.trn.length) trainDay(me);
      for (const id in me.bop) { const step = (drift.power_balance_daily || 0) + (drift.power_balance_weekly || 0) / 7; if (step) setBalance(tag, id, me.bop[id].v + step); }
      if (W.day % 7 === 3) {
        for (const id in me.ideas) { const i = ideaOf(id); if (i && i.leaves && i.leaves(self()) === true) dropIdea(tag, id); }
        if (W.ai || W.auto.gov) govern();
        if (W.ai || W.auto.build) planBuilding();
        if (gear.size && (W.auto.arms || (W.ai && !options.unarmed))) planMaking();
        if (armyKnown && (W.auto.army || (W.ai && !options.unarmed))) planArmy();
      }
      if (techs.size && (W.ai || W.auto.tech)) planResearch();

      if (W.focus) {
        const f = grove().byId.get(W.focus.id), ok = easy.checks || (!barred(f, tag) && (f.ready === yes || f.ready(self()) !== false));
        if (easy.focus) W.focus.p = W.focus.need;
        if (!ok && f.cancels && !f.goesOn) { note('cancel', T('Koşul bozuldu, odak iptal: {0}', plain(f.title)), { id: f.id }); W.focus = null; stops.push({ kind: 'cancel', id: f.id }); }
        else if (ok || f.goesOn) { if (++W.focus.p >= W.focus.need) finish(f, 'done'); }
      }
      if (W.steady) { const x = steadies.get(W.steady); if (!x || barred(x, tag) || (!easy.checks && x.ready(self()) === false)) { carryOn(''); stops.push({ kind: 'cancel' }); } }
      if (grove().skippable) { const c = self(); for (const f of reachable()) if (f.bypass && f.autoBypass && skips(f, c, tag)) finish(f, 'bypassed'); }

      followUp(tag);
      if (starters.length || seekingStarters) startMissions(tag, seekingStarters ? startersOf(tag) : starters);

      warDay();
      if (W.bw && W.bw.length) borderWarDay();
      worldDay();
      if (full && !W.calm) othersDay(); else if (W.men) playersDay();
      onAction(daily[0]); onAction(daily[1]);
      if (W.day % 7 === 0) { onAction(weekly[0]); onAction(weekly[1]); }
      if (dateOf(W.day)[2] === 1) {
        onAction(monthly[0]); onAction(monthly[1]);
        if (grove().branches.length) findHidden();
        if (me.elections && me.every && me.voted !== undefined && W.day - me.voted >= me.every * 30.4) { me.voted = W.day; note('gov', T('Seçim zamanı')); onAction('on_new_term_election'); }
      }
      if (W.day % 20 === 0 && natural.length) happen(tag, natural, 20);

      if (W.ai) {
        if (!W.focus) takeFocus(tag);
        decide(tag);
      } else if (!W.focus && !W.steady && !W.idle && grove().focuses.length) { W.idle = 1; stops.push({ kind: 'idle' }); }
      if (W.focus || W.steady) W.idle = 0;
    }
    function expire() {
      W.due = 1e9;
      for (const t in W.c) {
        const c = W.c[t];
        for (const id in c.ideas) if (c.ideas[id]) { if (c.ideas[id] <= W.day) { dropIdea(t, id); if (t === tag) note('idea', T('Süresi doldu: {0}', plain(ideaName(id)))); } else W.due = Math.min(W.due, c.ideas[id]); }
        for (const id in c.dyn) if (c.dyn[id]) { if (c.dyn[id] <= W.day) { delete c.dyn[id]; touch(t); } else W.due = Math.min(W.due, c.dyn[id]); }
        for (const [x, list] of Object.entries(c.wg || NOTHING)) for (const g of list) if (g.u && ((c.wg || NOTHING)[x] || NONE).includes(g)) {  // a script that hears of it may change the list
          if (g.u <= W.day) { dropReason(t, x, g.t); if (t === tag) note('war', T('Savaş gerekçesinin süresi doldu: {0}', countryName(x))); onAction('on_wargoal_expire', x, t); } else W.due = Math.min(W.due, g.u); }
      }
      const over = (until) => { if (until && until > W.day) W.due = Math.min(W.due, until); return Boolean(until) && until <= W.day; };
      for (const id in W.s) {
        const s = W.s[id];
        if (s.dyn) for (const m in s.dyn) if (over(s.dyn[m])) { const w = writeState(Number(id)); w.dyn = { ...w.dyn }; delete w.dyn[m]; changed(w); }
        if (s.sm && s.sm.filter(m => over(m[1])).length) { const w = writeState(Number(id)); w.sm = w.sm.filter(m => !m[1] || m[1] > W.day); changed(w); }
        for (const p in s.pm || NOTHING) for (const m in s.pm[p]) if (over(s.pm[p][m])) { s.pm = { ...s.pm, [p]: { ...s.pm[p] } }; delete s.pm[p][m]; }
      }
    }

    /* ----- start, save, rewind */

    function reset(o = {}) {
      const start = dayOf(o.start || data.start || '1936.1.1');
      W = {
        v: 6, tag, day: start, start, hour: 0, gv: {}, seed: (o.seed ?? options.seed ?? 1) | 0, c: {}, s: {}, gf: {}, q: [], fired: {}, ask: [], threat: Number((play.bookmarks || []).find(b => b[2] && dayOf(b[1]) === start)?.[2]) || 0, focus: null, fac: {}, tgt: {},
        dec: {}, mis: {}, wait: {}, taken: {}, hid: {}, byp: {}, open: {}, as: { ...(o.assume || {}) }, dlc: true, hist: true, ai: Boolean(options.ai), due: 1e9, idle: 0, last: '',
        live: (o.live ?? (options.live && !options.calm)) ? 1 : 0, calm: options.calm ? 1 : 0, easy: {}, hand: 0, bat: {}, just: {}, mail: [], deal: null, over: 0, dice: 0, asked: 0, logged: 0, hist2: [], past: 0, late: [], dmg: {}, running: false, quiet: true, auto: { ...(o.auto || {}) }, great: [], mile: {}, home: {},
      };
      if (watched) W.ai = true;
      readNations(start);
      forget();
      log.length = 0; owned = null; usables.clear(); sought.clear(); allowedJobs.clear(); frontiers.clear(); techFrontier = null; onOffer = null; worked = null; moves++; stops = [];
      wishes.clear(); modifiers.clear(); riches.clear(); held.clear(); techSums.clear(); factories.clear(); unknown.clear(); problems.clear(); missing.clear(); passed.clear();
      for (const [map, key, value] of flaws) map.set(key, value);
      const me = country(tag);
      const later = [];
      for (const s of baseStates.values()) if (s.do) effects(parse(s.do))(new Ctx(s.id, s.id, s.owner, null));  // what the file of the state says itself
      for (const s of baseStates.values()) for (const [date, body] of s.later || []) if (dayOf(date) <= start) later.push([dayOf(date), body, s.id]);
      for (const [, body, id] of later.sort((a, b) => a[0] - b[0])) effects(parse(body))(new Ctx(id, id, id, null));
      const now = [], dated = [];
      for (const e of parse(play.start)) if (isDate(e.k) || /^\d+\.\d+\.\d+/.test(e.k)) { if (dayOf(e.k) <= start) dated.push(e); } else now.push(e);
      effects(now)(self());
      for (const e of dated.sort((a, b) => dayOf(a.k) - dayOf(b.k))) effects(e.v)(self());
      firstArmy(me, me.oob);
      delete me.oob;
      me.boats = firstBoats(tag);
      if (fuelKnown) tank(tag, 0.5);
      if (!me.gov) me.gov = ideologies.includes('neutrality') ? 'neutrality' : ideologies[0];
      if (!Object.keys(me.pop).length) me.pop[me.gov] = 100;
      startLaws();
      if (warKnown) { settleNations(); muster(); }
      // Who has what on the first day, where a later start differs from the files of the states.
      for (const id in W.s) { const b = baseStates.get(Number(id)); if (b && b.owner !== W.s[id].owner) W.home[id] = W.s[id].owner; }
      W.past = deedsBefore(start);
      firstChoice();
      rankPowers();
      W.slot0 = me.slots;
      W.running = true; W.quiet = Boolean(options.quiet);
      findHidden();
      onAction('on_startup');
      stops = [];
      for (const _ of W.ask) stops.push({ kind: 'event' });
      return api;
    }
    // What was worked out from the world before this one.
    function forget() { boons.clear(); orgLists.clear(); projectLists.clear(); unsum(); uncount(); stirring = null; heldLists = posted = warring = everyone = null; ranks.clear(); stirred.clear(); borderStamp = checked = holdersAt = warMoves = warPacts = -1; still = false; bound = null; camps.clear(); mights.clear(); pacts++; counted = crowd = null; harbourMoves = plantMoves = leadsDay = landedDay = -1; nextCommander = 0; }
    // Of the other countries only what is not as at the start: there may be a hundred of them, and 400 saved days.
    // What is compared has been written down already, so the text of a save is put together from the pieces.
    const plainNow = new Map();
    const piece = (out, k, js) => (js === undefined ? out : `${out}${out ? ',' : ''}"${k}":${js}`);
    function thin(t) {
      const c = W.c[t];
      let out = '';
      let b = plainNow.get(t);
      if (!b) { b = blank(t); for (const k in b) if (typeof b[k] === 'object') b[k] = JSON.stringify(b[k]); plainNow.set(t, b); }
      for (const k in c) {
        const v = c[k];
        if (typeof v !== 'object') { if (v !== b[k]) out = piece(out, k, JSON.stringify(v)); continue; }
        const js = JSON.stringify(v);
        if (js !== b[k]) out = piece(out, k, js);
      }
      return `{${out}}`;
    }
    // The same for states: hundreds change hands in a great war.
    const groundNow = new Map();
    function thinState(id) {
      const s = W.s[id], b = baseStates.get(Number(id));
      let out = '';
      if (!b) return JSON.stringify(s);
      let known = groundNow.get(id);
      if (!known) { known = {}; for (const k in b) if (typeof b[k] === 'object') known[k] = JSON.stringify(b[k]); groundNow.set(id, known); }
      for (const k in s) if (s[k] !== b[k]) { const js = JSON.stringify(s[k]); if (typeof s[k] !== 'object' || js !== known[k]) out = piece(out, k, js); }
      let gone = null;
      for (const k in b) if (s[k] === undefined && b[k] !== undefined) (gone = gone || []).push(k);
      if (gone) out = piece(out, 'gone', JSON.stringify(gone));
      return `{${out}}`;
    }
    const save = () => {
      let all = '', c = '', s = '';
      for (const t in W.c) c = piece(c, t, t === tag ? JSON.stringify(W.c[t]) : thin(t));
      for (const id in W.s) s = piece(s, id, thinState(id));
      for (const k in W) all = piece(all, k, k === 'c' ? `{${c}}` : k === 's' ? `{${s}}` : JSON.stringify(W[k]));
      return `{${all}}`;
    };
    function load(saved) {
      W = typeof saved === 'string' ? JSON.parse(saved) : saved;
      readNations(W.start);
      forget();
      if (W.v < 5) Object.assign(W, { live: 0, hand: 0, bat: {}, just: {}, mail: [], deal: null, over: 0, dice: 0, asked: 0 });  // before wars were fought
      if (!W.great) Object.assign(W, { great: [], mile: {} });
      if (!W.home) W.home = {};
      if (!W.dmg) Object.assign(W, { dmg: {}, calm: 0, easy: {} });
      for (const t in W.c) W.c[t] = { ...blank(t), ...W.c[t] };
      for (const id in W.s) { const b = baseStates.get(Number(id)); if (b) W.s[id] = { ...b, b: { ...b.b }, cores: [...b.cores], fl: { ...b.fl }, ...W.s[id] }; else { delete W.s[id]; continue; } for (const k of W.s[id].gone || NONE) delete W.s[id][k]; delete W.s[id].gone; }
      if (!W.great.length) rankPowers();
      // The mod may have changed since: what it no longer contains cannot go on.
      if (W.tree && !treeOfMod(W.tree)) W.tree = '';
      if (W.focus && !grove().byId.has(W.focus.id)) W.focus = null;
      // The quiet world does not know the decisions of the game itself: they wait until they are known again.
      const { rest: put = {} } = W;
      const rest = {};
      for (const [who, m] of [['', W], ...Object.entries(W.c).map(([t, c]) => [t, c.mind]).filter(x => x[1])]) for (const kind of ['dec', 'mis']) {
        const key = `${who}|${kind}`, list = m[kind], back = put[key] || NOTHING;
        for (const id in back) if (!(id in list)) list[id] = back[id];
        for (const id in list) if (!decisionOf(id)) { (rest[key] = rest[key] || {})[id] = list[id]; delete list[id]; }
      }
      if (Object.keys(rest).length) W.rest = rest; else delete W.rest;
      for (const c of Object.values(W.c)) if (c.spj) { const known = (id) => (play.projects || NOTHING)[id] !== undefined; c.spj.on = c.spj.on.filter(x => known(x.id)); c.spj.ask = c.spj.ask.filter(a => known(a.p)); }
      const old = W.v < 4;
      if (old) {  // saved before there were advisors, buildings and research, or before production and the army
        Object.assign(W, { v: 5, gv: W.gv || {}, auto: W.auto || {} });
        for (const t in W.c) {
          const c = W.c[t];
          for (const k in c.v) if (k.startsWith('character@')) { c.men[k.slice(10)] = 1; delete c.v[k]; }
        }
      }
      W.ask = W.ask.filter(job => events.has(job.id));
      if (play.extra === false) for (const job of W.q) if (!events.has(job.id)) outside.add(job.id);  // it was known when it was put there, with more than the mod in play
      if (W.past === undefined || W.past > readDeeds().length) Object.assign(W, { past: deedsBefore(W.day), late: [] });
      W.late = W.late.filter(i => i < deeds.length);
      owned = null; usables.clear(); sought.clear(); allowedJobs.clear(); frontiers.clear(); techFrontier = null; onOffer = null; worked = null; moves++; riches.clear(); modifiers.clear(); held.clear(); techSums.clear(); factories.clear(); unknown.clear(); stops = [];
      if (old) {
        const list = {}, all = parse(play.start || ''), from = dayOf(data.start || '1936.1.1');
        for (const e of [...all, ...all.filter(x => isList(x.v) && isDate(x.k) && dayOf(x.k) <= from).flatMap(x => x.v)]) if (/^(set_)?(naval_|air_)?oob$/.test(e.k)) list[e.k === 'oob' ? 'set_oob' : e.k] = e.v;
        firstArmy(country(tag), list);
      }
      for (const slot of country(tag).lab) if (slot.t && !techs.has(slot.t)) Object.assign(slot, { t: '', p: 0 });
      for (const id in country(tag).bop) if (!bops.has(id)) delete country(tag).bop[id];
      country(tag).que = country(tag).que.filter(q => yards.has(q.b) && stateOf(q.s) && (!q.at || yards.get(q.b).prov));
      country(tag).lines = country(tag).lines.filter(l => (gearOf(l.e) || {}).cost > 0 && l.p >= 0);
      if (log.length > W.logged) log.length = W.logged;
      if (W.v < 5) for (const t in W.c) if (W.c[t].wars.length) W.c[t].at0 = W.day;
      if (W.v < 6) {  // before planes, ships, fuel and commanders were followed
        const c = country(tag);
        W.v = 6;
        c.boats = firstBoats(tag);
        if (c.planes) c.wing = PLANE_SPLIT.map(k => k * c.planes);
        if (c.ships) c.navy = SHIP_SPLIT.map(k => k * c.ships);
        delete c.planes; delete c.ships;
        for (const id in c.men) enlist2(id, c);
      }
      if (warKnown) muster();
      if (trail !== null) { for (const w of watches.values()) w.seen = w.seen.filter(x => x[0] <= W.day); for (const w of readers) w.by = w.by.filter(x => x.day <= W.day); settleHalts(); }
      return api;
    }

    /* ----- explaining scripts */

    const num = (n, digits = 2) => (typeof n === 'number' ? (options.format || String)(Math.round(n * 10 ** digits) / 10 ** digits) : isList(n) ? source({ k: '', v: n }) : String(n));
    const signed = (n) => (typeof n === 'number' ? `${n < 0 ? '−' : n > 0 ? '+' : ''}${num(Math.abs(n))}` : num(n));
    const share = (n) => `${n < 0 ? '−' : '+'}${T('%{0}', num(Math.abs(n) * 100, 1))}`;
    const tone = (n) => (n > 0 ? 'good' : n < 0 ? 'bad' : '');
    const big = (n) => `${n > 0 ? '+' : ''}${Math.round(n).toLocaleString('en-US')}`;
    const PLUS = {
      add_compliance: [T('Uyum'), signed], add_resistance: [T('Direniş'), n => signed(n)], set_compliance: [T('Uyum'), num], set_resistance: [T('Direniş'), num], add_nuclear_bombs: [T('Atom bombası'), signed], add_legitimacy: [T('Meşruiyet'), signed], set_legitimacy: [T('Meşruiyet'), num],
      add_political_power: [T('Politik Güç'), signed], add_stability: [T('İstikrar'), share], add_war_support: [T('Savaş Desteği'), share],
      add_manpower: [T('İnsan Gücü'), big], add_command_power: [T('Komuta gücü'), signed], army_experience: [T('Kara Tecrübesi'), signed],
      navy_experience: [T('Deniz Tecrübesi'), signed], air_experience: [T('Hava Tecrübesi'), signed], add_research_slot: [T('Araştırma Slotu'), signed],
      add_threat: [T('Dünya gerginliği'), signed], add_fuel: [T('Yakıt'), n => signed(n / 40)], set_fuel_ratio: [T('Yakıt deposunun doluluğu'), n => T('%{0}', num(n * 100, 1))], army_leader_xp: [T('Kara komutanlarının tecrübesi'), signed], add_extra_state_shared_building_slots: [T('Yapı alanı'), signed],
      set_political_power: [T('Politik Güç'), num], set_stability: [T('İstikrar'), n => T('%{0}', num(n * 100, 1))], set_war_support: [T('Savaş Desteği'), n => T('%{0}', num(n * 100, 1))],
      set_research_slots: [T('Araştırma Slotu'), num],
    };
    const constant = (v, c) => { const n = number(v); const x = typeof n === 'function' ? (W ? n(c || self()) : null) : n; return x === null ? v : x; };
    const nameOf = (v, c) => { if (isList(v)) return '?'; const s = scopeKey(v); if (!s) return v; const x = c ? s(c) : isTag(v) ? v : undefined; return x === undefined || x === null ? v : scopeName(x); };
    const line = (t, kind = '', kids) => (kids ? { t, tone: kind, kids } : { t, tone: kind });

    const MODIFIER_NAMES = {
      political_power_gain: T('Günlük Politik Güç'), political_power_factor: T('Politik Güç kazancı'), stability_factor: T('İstikrar'), stability_weekly: T('Haftalık istikrar'),
      war_support_factor: T('Savaş Desteği'), war_support_weekly: T('Haftalık savaş desteği'), conscription: T('Askere alınabilir nüfus'), conscription_factor: T('Askere alma çarpanı'),
      production_speed_buildings_factor: T('İnşaat hızı'), industrial_capacity_factory: T('Fabrika üretimi'), industrial_capacity_dockyard: T('Tersane üretimi'),
      consumer_goods_factor: T('Tüketim malları'), consumer_goods_expected_value: T('Tüketim malları'), min_export: T('Pazara çıkan kaynak'), global_building_slots_factor: T('Yapı alanı'), political_advisor_cost_factor: T('Siyasi danışman bedeli'), power_balance_daily: T('Günlük güç dengesi'), power_balance_weekly: T('Haftalık güç dengesi'), research_speed_factor: T('Araştırma hızı'), army_attack_factor: T('Ordu saldırısı'), army_defence_factor: T('Ordu savunması'),
      army_core_attack_factor: T('Kendi topraklarında saldırı'), army_core_defence_factor: T('Kendi topraklarında savunma'), army_morale_factor: T('Moral'), army_org_factor: T('Organizasyon'),
      training_time_factor: T('Eğitim süresi'), monthly_population: T('Aylık nüfus artışı'), command_power_gain: T('Günlük komuta gücü'), command_power_gain_mult: T('Komuta gücü kazancı'),
      production_factory_max_efficiency_factor: T('Üretim verimliliği üst sınırı'), local_resources_factor: T('Kaynak kazancı'), justify_war_goal_time: T('Savaş gerekçesi süresi'),
      ai_focus_defense_factor: '', experience_gain_army_factor: T('Kara tecrübesi kazancı'), army_speed_factor: T('Ordu hızı'), dig_in_speed_factor: T('Siper kazma hızı'),
      experience_gain_navy_factor: T('Deniz tecrübesi kazancı'), experience_gain_air_factor: T('Hava tecrübesi kazancı'), land_doctrine_cost_factor: T('Kara doktrini bedeli'), naval_doctrine_cost_factor: T('Deniz doktrini bedeli'), air_doctrine_cost_factor: T('Hava doktrini bedeli'),
      army_armor_attack_factor: T('Zırhlı birliklerin saldırısı'), army_armor_defence_factor: T('Zırhlı birliklerin savunması'), army_infantry_attack_factor: T('Piyade saldırısı'), army_infantry_defence_factor: T('Piyade savunması'),
      army_fuel_consumption_factor: T('Ordunun yakıt tüketimi'), navy_fuel_consumption_factor: T('Donanmanın yakıt tüketimi'), air_fuel_consumption_factor: T('Uçakların yakıt tüketimi'), supply_consumption_factor: T('İkmal tüketimi'),
      max_planning: T('En yüksek plan bonusu'), planning_speed: T('Plan hazırlama hızı'), max_dig_in: T('En derin siper'), fuel_gain_factor: T('Yakıt üretimi'), max_fuel_factor: T('Yakıt deposu'),
      navy_capital_ship_attack_factor: T('Büyük gemilerin saldırısı'), navy_capital_ship_defence_factor: T('Büyük gemilerin savunması'), navy_screen_attack_factor: T('Refakat gemilerinin saldırısı'), navy_screen_defence_factor: T('Refakat gemilerinin savunması'),
      navy_submarine_attack_factor: T('Denizaltı saldırısı'), navy_submarine_defence_factor: T('Denizaltı savunması'), naval_coordination: T('Filo uyumu'), convoy_escort_efficiency: T('Konvoy koruması'), convoy_raiding_efficiency_factor: T('Konvoy avı'),
      local_building_slots: T('Yapı yeri'), local_building_slots_factor: T('Yapı yeri'), global_building_slots: T('Yapı yeri'), local_factories: T('Kullanılabilen fabrika'), local_manpower: T('Buradan gelen insan gücü'), local_non_core_manpower: T('Yabancı halktan insan gücü'), non_core_manpower: T('Yabancı halktan insan gücü'),
      recruitable_population_factor: T('Askere alma çarpanı'), state_resources_factor: T('Kaynak kazancı'), state_production_speed_buildings_factor: T('İnşaat hızı'), compliance_growth: T('Uyum artışı'), compliance_gain: T('Günlük uyum'), resistance_target: T('Direniş hedefi'), resistance_growth: T('Direniş artışı'), resistance_decay: T('Direnişin azalması'),
      local_supplies: T('İkmal'), required_garrison_factor: T('Gereken garnizon'), resistance_damage_to_garrison: T('Garnizon kayıpları'), industry_repair_factor: T('Onarım hızı'),
      encryption_factor: T('Şifreleme'), decryption_factor: T('Şifre çözme'), encryption: T('Şifreleme'), decryption: T('Şifre çözme'), civilian_intel_factor: T('Sivil istihbarat'), army_intel_factor: T('Kara istihbaratı'), navy_intel_factor: T('Deniz istihbaratı'), airforce_intel_factor: T('Hava istihbaratı'), operative_slot: T('Ajan yeri'), training_time_army_factor: T('Eğitim süresi'),
      civilian_factory_use: T('Kullanılan sivil fabrika'), special_project_speed_factor: T('Özel proje hızı'), breakthrough_progress_factor: T('Buluş hızı'), military_industrial_organization_research_bonus: T('Kuruluşların araştırma bonusu'), military_industrial_organization_task_capacity: T('Kuruluşların iş sayısı'), military_industrial_organization_funds_gain: T('Kuruluşların fon kazancı'), military_industrial_organization_size_up_requirement: T('Kuruluşların büyüme bedeli'), military_industrial_organization_design_team_assign_cost: T('Tasarımın günlük bedeli'), military_industrial_organization_industrial_manufacturer_assign_cost: T('Üretimin günlük bedeli'),
      air_superiority_efficiency: T('Avcı uçaklarının etkisi'), air_cas_efficiency: T('Yakın destek uçaklarının etkisi'), air_attack_factor: T('Hava saldırısı'), air_defence_factor: T('Hava savunması'), air_strategic_bomber_bombing_factor: T('Stratejik bombardıman'),
      drift_defence_factor: T('İdeolojik savunma'), research_sharing_per_country_bonus: T('Ortak araştırma'), research_sharing_per_country_bonus_factor: T('Ortak araştırma kazancı'), opinion_gain_monthly: T('Aylık ilişki kazancı'), opinion_gain_monthly_factor: T('İlişki geliştirme hızı'),
      acclimatization_cold_climate_gain_factor: T('Soğuğa alışma'), acclimatization_hot_climate_gain_factor: T('Sıcağa alışma'), navy_max_range_factor: T('Donanma menzili'), air_cas_present_factor: T('Yakın desteğin etkisi'), naval_invasion_penalty: T('Çıkarma cezası'),
      extra_trade_to_overlord_factor: T('Efendiye satılan kaynak'), overlord_trade_cost_factor: T('Efendinin ödediği ticaret bedeli'), peace_score_ratio_transferred_to_overlord: T('Barışta efendiye geçen puan'), faction_influence_contribution_factor: T('İttifaktaki nüfuz'),
    };
    // Some numbers are better when they fall.
    const LOWER = /consumer_goods|_time|cost|justify|attrition|penalty|consumption|transferred_to_overlord/, NEUTRAL = /_drift$|^power_balance_|^min_export$/;
    // Names that hold the name of a building or a resource.
    const WITH_NAMES = [
      [/^(?:state_)?production_speed_(\w+)_factor$/, buildingName, T('{0} yapım hızı')], [/^(?:state_)?repair_speed_(\w+)_factor$/, buildingName, T('{0} onarım hızı')],
      [/^(?:temporary_)?state_resource_(?!cost_)(\w+)$/, resourceName, '{0}'], [/^state_resource_cost_(\w+)$/, resourceName, T('{0} gideri')], [/^(?:state|local)_resources_(\w+)_factor$/, resourceName, T('{0} kazancı')],
      [/^country_resource_(?!cost_)(\w+)$/, resourceName, '{0}'], [/^country_resource_cost_(\w+)$/, resourceName, T('{0} gideri')],
      [/^state_(\w+)_max_level_terrain_limit$/, buildingName, T('{0} arazi sınırı')],
    ];
    function ownWords(key) { for (const [test, name, words3] of WITH_NAMES) { const m = test.exec(key); if (m && (name === resourceName || BUILDING_KEYS.has(m[1]))) return words3.replace('{0}', name(m[1])); } return ''; }
    // What the simulation makes of the modifiers of a state; the others are only shown.
    const LIVED = /^(local_building_slots(_factor)?|local_factories|local_manpower|(local_)?non_core_manpower|recruitable_population_factor|(temporary_)?state_resource_\w+|(state|local)_resources_(\w+_)?factor|state_(production|repair)_speed_\w+|compliance_(growth|gain)|resistance_(target|growth))$/;
    function describeModifiers(body) {
      const out = [];
      for (const e of body || []) {
        if (isList(e.v)) continue;
        const n = Number(e.v);
        if (!Number.isFinite(n)) continue;
        const name = MODIFIER_NAMES[e.k] !== undefined ? MODIFIER_NAMES[e.k] : plain(text(`MODIFIER_${e.k.toUpperCase()}`) || text(e.k))
          || ownWords(e.k) || ( /_drift$/.test(e.k) ? T('Günlük {0} desteği', ideologyName(e.k.slice(0, -6))) : e.k.replace(/_/g, ' '));
        if (!name) continue;
        const flat = /_gain$|_drift$|^max_(?!planning|\w+_factor$)|_slots?$|_range$|^(temporary_)?(state|country)_resource_/.test(e.k) || Math.abs(n) >= 5;
        out.push(line(`${name}: ${flat ? signed(n) : share(n)}`, NEUTRAL.test(e.k) ? '' : tone(LOWER.test(e.k) ? -n : n)));
      }
      return out;
    }
    const describeTraits = (traits) => (traits || []).map(t => line(text(t) || t, '', play.traits[t] === undefined ? undefined : describeModifiers(parse(play.traits[t]))));
    const describeResearch = (ast) => all(ast, 'research_bonus').flatMap(e => numbers(e.v)).map(([k, n]) => line(`${T('Araştırma')}, ${text(k) || k.replace(/_/g, ' ')}: ${share(n)}`, tone(n)));
    const describeIdea = (id) => { const i = ideaOf(id); return i ? [...describeTraits(i.traits), ...all(i.ast, 'modifier').flatMap(e => describeModifiers(e.v)), ...describeResearch(i.ast)] : []; };
    const ideaLine = (label, id, kind) => { const kids = describeIdea(id); return line(`${label}: ${ideaName(id)}`, kind, kids.length ? kids : undefined); };
    const listNames = {
      every_: { state: T('Uyan her eyalet'), country: T('Uyan her ülke') }, random_: { state: T('Rastgele bir eyalet'), country: T('Rastgele bir ülke') },
      any_: { state: T('Herhangi bir eyalet'), country: T('Herhangi bir ülke') }, all_: { state: T('Bütün eyaletler'), country: T('Bütün ülkeler') },
    };
    const listName = (start, key) => listNames[start][/state$/.test(key) ? 'state' : 'country'];
    const nameOfOrg = (v) => { const id = String(v).replace(/^mio:/, ''); return (play.orgs || NOTHING)[id] === undefined ? id : plain(orgName(tag, id)); };
    const nameOfProject = (v) => plain(projectName(tag, String(isList(v) ? get(v, 'project', '?') : v).replace(/^sp:/, '')));
    const nameOfField = (v) => (v === 'all' ? T('bütün alanlar') : plain(text(v) || String(v).replace(/_/g, ' ')));
    const nameOfAim = (v) => plain(localOf(tag, (aims.get(v) || { key: String(v) }).key)), nameOfRule = (v) => plain(localOf(tag, (pactRules.get(v) || { key: String(v) }).key));
    const traitLine = (sign, how) => v => [line(`${sign}: ${text(fieldOr(v, 'trait')) || fieldOr(v, 'trait')}`, how, play.traits[fieldOr(v, 'trait')] === undefined ? undefined : describeModifiers(parse(play.traits[fieldOr(v, 'trait')])))];
    const EXPLAIN = {
      ...Object.fromEntries(['add_trait', 'add_unit_leader_trait', 'add_corps_commander_trait', 'add_timed_unit_leader_trait', 'add_scientist_trait'].map(k => [k, traitLine(T('Özellik kazanır'), 'good')])), ...Object.fromEntries(['remove_trait', 'remove_unit_leader_trait'].map(k => [k, traitLine(T('Özelliği kaybeder'), '')])),
      ...Object.fromEntries(Object.keys(ORG_STATS).flatMap(k => ['set', 'add'].map(how => [`${how}_mio_${k}`, (v, c) => { const n = constant(v, c); return [typeof n !== 'number' ? line(`${STAT_NAMES[k]}: ${num(n)}`) : how === 'add' ? statLine(k, n) : line(`${STAT_NAMES[k]} = ${num(n)}`)]; }]))),
      add_mio_funds: (v, c) => [line(`${T('Fon')}: ${signed(constant(v, c))}`, 'good')], add_mio_size: (v, c) => [line(`${T('Boy')}: ${signed(constant(v, c))}`, 'good')],
      complete_mio_trait: (v, c) => { const id = c ? partOf(c.s, 'mio') : '', x = id && orgOf(id).traits.get(fieldOr(v, 'trait')); return [line(T('Kuruluş özelliği: {0}', x ? plain(localOf(tag, x.key)) : fieldOr(v, 'trait')), 'good', x ? partLines(x) : undefined)]; },
      add_equipment_bonus: v => [line(T('Teçhizat bonusu'), 'good', boonsAsLines(boonLines(get(v, 'bonus', []))))], add_unit_bonus: v => [line(T('Birlik bonusu'), 'good', boonsAsLines(boonLines(v)))],
      add_breakthrough_points: (v, c) => [line(`${T('Buluş puanı')}, ${nameOfField(get(v, 'specialization', 'all'))}: ${signed(constant(get(v, 'value', '0'), c))}`, 'good')], add_breakthrough_progress: (v, c) => [line(`${T('Buluş ilerlemesi')}, ${nameOfField(get(v, 'specialization', 'all'))}: ${signed(constant(get(v, 'value', '0'), c))}`, 'good')],
      complete_special_project: v => [line(T('Özel proje: {0}', nameOfProject(v)), 'good')], create_intelligence_agency: () => [line(T('İstihbarat teşkilatı kurulur'), 'good')], upgrade_intelligence_agency: v => [line(T('Teşkilat geliştirmesi: {0}', plain(localOf(tag, v))), 'good')],
      generate_scientist_character: () => [line(T('Yeni bir bilim insanı'), 'good')], add_scientist_level: (v, c) => [line(`${T('Bilim insanının düzeyi')}, ${nameOfField(get(v, 'specialization', 'all'))}: ${signed(constant(get(v, 'level', '1'), c))}`, 'good')], injure_scientist_for_days: (v, c) => [line(T('Bilim insanı {0} gün çalışamaz', num(constant(v, c))), 'bad')],
      create_faction_from_template: v => [line(T('İttifak kurulur: {0}', plain(text(isList(v) ? get(v, 'name', get(v, 'template', '')) : (molds.get(v) || { key: v }).key) || (isList(v) ? get(v, 'template', '') : v))), 'good')],
      add_faction_goal: v => [line(T('İttifak hedefi: {0}', nameOfAim(v)))], faction_add_goal: v => [line(T('İttifak hedefi: {0}', nameOfAim(v)))], complete_faction_goal: v => [line(T('İttifak hedefi tamamlanır: {0}', nameOfAim(v)), 'good')], set_faction_manifest: v => [line(T('İttifakın ana hedefi: {0}', nameOfAim(v)))], set_faction_rule: v => [line(T('İttifak kuralı: {0}', nameOfRule(v)))],
      add_ideas: v => words(v).map(id => ideaLine(T('Milli Ruh'), id, 'good')), remove_ideas: v => words(v).map(id => line(`${T('Milli Ruh Kaldır')}: ${ideaName(id)}`, '')),
      swap_ideas: v => [ideaLine(T('{0} yerine', ideaName(get(v, 'remove_idea', ''))), get(v, 'add_idea', ''), '')],
      add_timed_idea: v => [ideaLine(T('{0} gün süreyle', get(v, 'days', '?')), get(v, 'idea', ''), 'good')],
      country_event: v => [explainEvent(v)], news_event: v => [explainEvent(v)], state_event: v => [explainEvent(v)],
      add_popularity: v => { const n = constant(get(v, 'popularity', '0')); return [line(`${T('{0} desteği', ideologyName(groupOf(get(v, 'ideology', ''))))}: ${typeof n === 'number' ? share(n) : n}`, '')]; },
      set_politics: v => (get(v, 'ruling_party') ? [line(T('Yönetim: {0}', ideologyName(groupOf(get(v, 'ruling_party')))), '')] : []),
      set_popularities: v => [line(T('Parti desteği: {0}', v.filter(e => e.k).map(e => `${ideologyName(groupOf(e.k))} ${T('%{0}', e.v)}`).join(', ')), '')],
      add_building_construction: v => [line(`${buildingName(get(v, 'type', ''))}: ${signed(Number(constant(get(v, 'level', '1'))) || 0)}`, 'good')],
      add_offsite_building: v => [line(`${T('Harita dışı')} ${buildingName(get(v, 'type', ''))}: ${signed(Number(get(v, 'level', '1')) || 0)}`, 'good')],
      remove_building: v => [line(`${buildingName(get(v, 'type', ''))}: -${get(v, 'level', '1')}`, 'bad')],
      set_country_flag: () => [], clr_country_flag: () => [], set_global_flag: () => [], clr_global_flag: () => [], modify_country_flag: () => [], modify_global_flag: () => [], set_state_flag: () => [],
      hidden_effect: () => [], log: () => [], custom_effect_tooltip: (v, c) => { const k = isList(v) ? get(v, 'localization_key', '') : v; const s = text(k, c) || k; return s.trim() ? s.split('\n').map(x => line(x)) : []; }, effect_tooltip: (v, c) => describe(v, c),
      declare_war_on: (v, c) => [line(T('Savaş ilanı: {0}', nameOf(get(v, 'target', ''), c)), 'bad')], create_wargoal: (v, c) => [line(T('Savaş gerekçesi: {0}', nameOf(get(v, 'target', ''), c)), 'good')],
      start_civil_war: (v, c) => { const n = constant(get(v, 'size', '0.5'), c); return [line(`${T('İç savaş')}: ${ideologyName(groupOf(get(v, 'ideology', '')))}${typeof n === 'number' ? ` (${T('%{0}', num(n * 100))})` : ''}`, 'bad')]; },
      set_truce: (v, c) => [line(T('{0} ile {1} gün ateşkes', nameOf(get(v, 'target', ''), c), get(v, 'days', '180')))], set_rule: v => v.filter(e => e.k && e.k !== 'desc').map(e => line(`${T('Kural')}: ${text(e.k) || e.k.replace(/_/g, ' ')}: ${e.v === 'yes' ? T('Evet') : T('Hayır')}`)),
      release_autonomy: (v, c) => [line(T('Kukla olur: {0}', nameOf(get(v, 'target', ''), c)), 'good')],
      annex_country: (v, c) => [line(T('İlhak: {0}', nameOf(get(v, 'target', ''), c)), 'good')], puppet: (v, c) => [line(T('Kukla olur: {0}', nameOf(isList(v) ? get(v, 'target', '') : v, c)), 'good')],
      give_resource_rights: (v, c) => [line(T('Kaynak hakkı verilir: {0} → {1}', nameOf(get(v, 'state', 'THIS'), c), nameOf(get(v, 'receiver', ''), c)))], remove_resource_rights: (v, c) => [line(T('Kaynak hakkı kalkar: {0}', nameOf(isList(v) ? get(v, 'state', 'THIS') : v, c)))],
      send_embargo: (v, c) => [line(T('Ambargo başlar: {0}', nameOf(isList(v) ? get(v, 'target', '') : v, c)))], break_embargo: (v, c) => [line(T('Ambargo kalkar: {0}', nameOf(isList(v) ? get(v, 'target', '') : v, c)))],
      set_victory_points: v => [line(T('Zafer puanı: {0} (il {1})', get(v, 'value', '0'), get(v, 'province', '?')))],
      add_collaboration: (v, c) => [line(T('İş birliği, {0}: {1}', nameOf(get(v, 'target', ''), c), get(v, 'value', '0')))], set_collaboration: (v, c) => [line(T('İş birliği, {0}: {1}', nameOf(get(v, 'target', ''), c), get(v, 'value', '0')))],
      transfer_state: (v, c) => [line(T('Eyalet alınır: {0}', nameOf(v, c)), 'good')], add_state_core: (v, c) => [line(T('Ulusal toprak olur: {0}', nameOf(v, c)), 'good')],
      create_faction: v => [line(T('İttifak kurulur: {0}', text(isList(v) ? get(v, 'name', '') : v) || (isList(v) ? get(v, 'name', '') : v)), 'good')], add_to_faction: (v, c) => [line(T('İttifaka katılır: {0}', nameOf(v, c)), 'good')], leave_faction: () => [line(T('İttifaktan ayrılır'))],
      white_peace: (v, c) => [line(T('Barış: {0}', nameOf(isList(v) ? get(v, 'tag', '') : v, c)))], release: (v, c) => [line(T('Bağımsız olur: {0}', nameOf(v, c)))],
      create_country_leader: v => [line(T('Yeni lider: {0}', text(get(v, 'name', '')) || get(v, 'name', '')))], promote_character: v => { const id = isList(v) ? get(v, 'character', '') : v; return [line(T('Yeni lider: {0}', text(get(parse(play.characters[id] || ''), 'name', id)) || id))]; },
      complete_national_focus: v => [line(T('Odak hemen biter: {0}', focusName(isList(v) ? get(v, 'focus', '') : v)), 'good')], unlock_national_focus: v => [line(T('Odak açılır: {0}', focusName(v)), 'good')],
      load_focus_tree: v => [line(T('Odak ağacı: {0}', isList(v) ? get(v, 'tree', '') : v))], inherit_technology: v => [line(T('Teknolojileri alınır: {0}', nameOf(v)), 'good')], unit_leader_event: v => [explainEvent(v)],
      set_technology: v => v.filter(e => e.k && e.k !== 'popup').map(e => line(T('Teknoloji: {0}', text(e.k) || e.k), 'good')),
      add_tech_bonus: v => [line(`${T('Araştırma')}: ${text(get(v, 'name', '')) || words(get(v, 'category', '')).join(', ')} ${find(v, 'bonus') ? share(Number(get(v, 'bonus', '0'))) : ''} ×${get(v, 'uses', '1')}`, 'good')],
      add_resource: v => { const n = constant(get(v, 'amount', '0')); return [line(`${resourceName(get(v, 'type', ''))}: ${signed(typeof n === 'number' ? n : 0)}`, typeof n === 'number' ? tone(n) : '')]; },
      activate_advisor: (v, c) => { const i = advisor(v, c || self()), id = isList(v) ? get(v, 'character', '') : v; return [line(T('Göreve gelir: {0}', i ? ideaName(i.id) : text(id) || id), 'good', i ? describeIdea(i.id) : undefined)]; },
      deactivate_advisor: (v, c) => { const i = advisor(v, c || self()), id = isList(v) ? get(v, 'character', '') : v; return [line(T('Görevden ayrılır: {0}', i ? ideaName(i.id) : text(id) || id))]; },
      add_advisor_role: v => { const role = get(v, 'advisor', []), slot = get(role, 'slot', ''); return [line(T('{0} artık danışman olabilir: {1}', personName(get(v, 'character', '')), seatName(slot)), 'good', describeTraits(words(get(role, 'traits', []))))]; },
      remove_advisor_role: v => [line(T('{0} artık danışman olamaz', personName(get(v, 'character', ''))))],
      set_power_balance: v => [line(T('Güç dengesi başlar: {0}', text(get(v, 'id', '')) || get(v, 'id', '')))], remove_power_balance: v => { const id = isList(v) ? get(v, 'id', '') : v; return [line(T('Güç dengesi biter: {0}', text(id) || id))]; },
      add_power_balance_value: v => { const n = constant(get(v, 'value', '0')), id = get(v, 'id', ''), b = country(tag).bop[id] || {}, d = bops.get(id) || {}, side = get(v, 'tooltip_side', n < 0 ? b.l || d.left : b.r || d.right) || id; return [line(`${text(side) || side}: ${typeof n === 'number' ? share(Math.abs(n)) : n}`)]; },
      add_equipment_to_stockpile: v => { const n = Number(get(v, 'amount', '0')); return [line(`${T('Teçhizat')}: ${big(n)} ${gearName(get(v, 'type', ''))}`, tone(n))]; },
      send_equipment: (v, c) => [line(`${nameOf(get(v, 'target', ''), c)}: ${get(v, 'amount', '')} ${gearName(get(v, 'type', get(v, 'equipment', '')))}`)],
      add_equipment_production: v => [line(T('Üretim hattı: {0}', gearName(get(get(v, 'equipment', []), 'type', ''))), 'good')],
      create_equipment_variant: v => [line(T('Yeni tasarım: {0}', plain(text(get(v, 'name', '')) || get(v, 'name', ''))), 'good')],
      division_template: v => [line(T('Yeni tümen şablonu: {0}', get(v, 'name', '')), 'good')],
      create_unit: v => { const m = /division_template\s*=\s*\\?"([^"\\]+)/.exec(get(v, 'division', '')); return [line(T('Yeni birlik: {0}', `${m ? m[1] : ''}${Number(get(v, 'count', '1')) > 1 ? ` ×${get(v, 'count')}` : ''}`), 'good')]; },
      add_doctrine_cost_reduction: v => { const n = constant(get(v, 'cost_reduction', '0')); return [line(`${T('Doktrin indirimi')}: ${typeof n === 'number' ? T('%{0}', num(n * 100, 1)) : num(n)} ×${get(v, 'uses', '1')}`, 'good')]; },
      ...Object.fromEntries(['create_corps_commander', 'create_field_marshal', 'create_navy_leader'].map(k => [k, v => [line(T('Yeni komutan: {0}', text(get(v, 'name', '')) || get(v, 'name', '')), 'good')]])),
      ...Object.fromEntries(['add_corps_commander_role', 'add_field_marshal_role', 'add_naval_commander_role'].map(k => [k, v => [line(T('Yeni komutan: {0}', personName(get(v, 'character', ''))), 'good')]])),
      load_oob: () => [line(T('Yeni birlikler gelir'), 'good')],
      build_railway: (v, c) => [line(T('Demiryolu döşenir (düzey {0})', get(v, 'level', '1')), 'good')], add_mastery: (v, c) => [line(`${T('Doktrin ustalığı')}, ${plain(text(mastered(v)) || mastered(v).replace(/_/g, ' '))}: ${signed(constant(get(v, 'amount', get(v, 'value', '0')), c))}`, 'good')],
      modify_tech_sharing_bonus: (v, c) => [line(`${T('Ortak araştırma')}, ${plain(text(clubOf(get(v, 'id', '')).name) || get(v, 'id', ''))}: ${share(constant(get(v, 'bonus', '0'), c))}`, 'good')], add_to_tech_sharing_group: v => [line(T('Ortak araştırma grubuna katılır: {0}', plain(text(clubOf(String(v)).name) || String(v))), 'good')],
      add_opinion_modifier: (v, c) => [line(T('{0} ile ilişki: {1}', nameOf(get(v, 'target', ''), c), text(get(v, 'modifier', '')) || get(v, 'modifier', '')))],
      add_named_threat: v => [line(`${T('Dünya gerginliği')}: ${signed(Number(get(v, 'threat', '0')))}`, 'bad')], set_cosmetic_tag: v => [line(T('Yeni ülke adı: {0}', text(`${v}_${W ? country(tag).gov : ''}`) || text(v) || v))],
      random: (v, c) => [line(T('%{0} ihtimalle:', get(v, 'chance', '100')), '', describe(without(v, 'chance'), c))],
      random_list: (v, c) => { const items = v.filter(e => isList(e.v) && e.k), sum = items.reduce((s, e) => s + (Number(e.k) || 0), 0) || 1; return items.map(e => { const kids = describe(without(e.v, 'modifier'), c); return line(T('%{0} ihtimalle:', num((Number(e.k) || 0) / sum * 100, 0)), '', kids.length ? kids : [line(T('Bir şey olmaz'))]); }); },
      activate_decision: v => [line(T('Karar: {0}', text(v) || v))], activate_mission: v => [line(T('Görev: {0}', text(v) || v))], unlock_decision_tooltip: v => [line(T('Yeni karar açılır: {0}', text(isList(v) ? get(v, 'decision', '') : v) || v))], unlock_decision_category_tooltip: v => [line(T('Yeni kararlar açılır: {0}', text(v) || v))],
      show_ideas_tooltip: v => words(v).map(id => ideaLine(T('Milli Ruh'), id, '')), set_temp_variable: () => [], mark_focus_tree_layout_dirty: () => [], save_event_target_as: () => [], recruit_character: () => [],
    };
    function explainEvent(v) {
      const id = isList(v) ? get(v, 'id', '') : v, d = isList(v) ? get(v, 'days') : undefined, h = isList(v) ? get(v, 'hours') : undefined;
      return line(`Event: ${eventName(id)}${d ? ` (${T('{0} gün sonra', d)})` : h ? ` (${T('{0} saat sonra', h)})` : ''}`, events.has(id) ? '' : 'bad');
    }

    const UNREADABLE = /\bNaN\b|\bundefined\b|\[object /;  // the code is not what the game expects: show the code itself

    // A script as lines a person can read: [{ t, tone, kids }]
    function describe(ast, c) {
      const out = [];
      if (isList(ast)) for (const e of ast) {
        const size = out.length;
        let readable = true;
        try { nested(() => describeOne(e, c, out)); } catch (_) { readable = false; }
        if (!readable || out.slice(size).some(l => UNREADABLE.test(l.t))) { out.length = size; out.push({ t: source(e), tone: '', raw: true }); }
      }
      return out;
    }
    function describeOne(e, c, out) {
      const { k, v } = e;
      if (!k || k === 'limit' || k === 'tooltip') return;
      if (PLUS[k]) { const n = constant(v, c); out.push(line(`${PLUS[k][0]}: ${typeof n === 'number' ? PLUS[k][1](n) : num(n)}`, k.startsWith('set_') ? '' : k === 'add_threat' ? tone(-n) : tone(n))); return; }
      if (EXPLAIN[k]) { out.push(...EXPLAIN[k](v, c)); return; }
      if (!isList(v)) {
        if (play.effects[k] !== undefined) { if (v !== 'no') out.push(...describe(parse(play.effects[k]), c)); }
        else if (!/variable$/.test(k) && !SILENT.has(k)) out.push({ t: source(e), tone: '', raw: true });
        return;
      }
      if (k === 'if' || k === 'else_if' || k === 'else') {
        const kids = describe(without(v, 'limit', 'else', 'else_if'), c), limit = get(v, 'limit', []);
        if (kids.length) out.push(line(k === 'else' ? T('Yoksa:') : T('Şu koşulla: {0}', limit.map(x => explain(x, c)).join(', ') || '-'), '', kids));
        for (const x of v) if (x.k === 'else' || x.k === 'else_if') out.push(...describe([x], c));
        return;
      }
      const list = listKey(k, ['every_', 'random_', 'global_every_'], v), to = scopeKey(k);
      if (list || to) {
        const s = to && c ? to(c) : undefined;
        const inside = s !== undefined && s !== null && (typeof s === 'string' || stateOf(s)) ? into(c, s) : null;
        const kids = describe(v, inside || c);
        if (kids.length) out.push(line(`${list ? listName(list[0], k) : inside ? scopeName(s) : /^\d+$/.test(k) ? stateName(Number(k)) : isTag(k) ? countryName(k) : k}:`, '', kids));
        return;
      }
      if (/variable$|_flag$/.test(k) || SILENT.has(k)) return;
      out.push({ t: source(e), tone: '', raw: true });
    }

    const YES_NO = {
      has_intelligence_agency: [T('İstihbarat teşkilatı var'), T('İstihbarat teşkilatı yok')], is_mio_assigned_to_task: [T('Kuruluş bir işte çalışıyor'), T('Kuruluş boşta')], is_scientist_injured: [T('Bilim insanı yaralı'), T('Bilim insanı sağlıklı')], is_scientist_active: [T('Bilim insanı bir projede'), T('Bilim insanı boşta')],
      is_demilitarized_zone: [T('Silahsız bölge'), T('Silahsız bölge değil')], is_occupied: [T('İşgal altında'), T('İşgal altında değil')], is_dynamic_country: [T('İç savaşta kopan ülke'), T('İç savaşta kopan ülke değil')],
      has_war: [T('Savaşta'), T('Savaşta değil')], is_in_faction: [T('İttifakta'), T('İttifakta değil')], is_faction_leader: [T('İttifak lideri'), T('İttifak lideri değil')],
      is_subject: [T('Bağımlı ülke'), T('Bağımsız ülke')], is_puppet: [T('Bağımlı ülke'), T('Bağımsız ülke')], is_ai: [T('Yapay zeka yönetiyor'), T('Oyuncu yönetiyor')], exists: [T('Ülke var'), T('Ülke yok')],
      always: [T('Her zaman'), T('Hiçbir zaman')], has_capitulated: [T('Teslim olmuş'), T('Teslim olmamış')], is_historical_focus_on: [T('Tarihi odaklar açık'), T('Tarihi odaklar kapalı')], has_civil_war: [T('İç savaş var'), T('İç savaş yok')], is_major: [T('Büyük güç'), T('Büyük güç değil')],
    };
    const LEVEL = {
      has_stability: [T('İstikrar'), 100], has_war_support: [T('Savaş Desteği'), 100], threat: [T('Dünya gerginliği'), 100], has_political_power: [T('Politik Güç'), 1], has_manpower: [T('İnsan Gücü'), 1],
      num_of_factories: [T('Fabrika sayısı'), 1], num_of_civilian_factories: [T('Sivil fabrika'), 1], num_of_military_factories: [T('Askeri fabrika'), 1], num_of_naval_factories: [T('Tersane'), 1],
      amount_research_slots: [T('Araştırma Slotu'), 1], has_army_experience: [T('Kara Tecrübesi'), 1], has_navy_experience: [T('Deniz Tecrübesi'), 1], has_air_experience: [T('Hava Tecrübesi'), 1], command_power: [T('Komuta gücü'), 1],
    };
    const SIGN = { '>': '>', '<': '<', '>=': '≥', '<=': '≤', '=': '=', '!=': '≠' };
    const showDate = (d) => (options.date ? options.date(...dateOf(d)) : dateOf(d).join('.'));
    const SAY = {
      has_military_industrial_organization: v => T('Sanayi kuruluşu: {0}', nameOfOrg(v)), has_mio_size: (v, c, op) => `${T('Boy')} ${SIGN[op] || op} ${v}`, has_mio_number_of_completed_traits: (v, c, op) => `${T('Seçilen özellik')} ${SIGN[op] || op} ${v}`, has_mio_policy_active: v => T('Politika: {0}', plain(localOf(tag, v))),
      is_mio_trait_completed: (v, c) => { const id = c ? partOf(c.s, 'mio') : '', x = id && orgOf(id).traits.get(fieldOr(v, 'trait')); return T('Kuruluş özelliği: {0}', x ? plain(localOf(tag, x.key)) : fieldOr(v, 'trait')); },
      is_special_project_completed: v => T('Biten özel proje: {0}', nameOfProject(v)), is_special_project_being_researched: v => T('Süren özel proje: {0}', nameOfProject(v)), has_breakthrough_points: v => `${T('Buluş puanı')}, ${nameOfField(get(v, 'specialization', ''))} ${SIGN[(find(v, 'value') || {}).op] || ''} ${get(v, 'value', '')}`,
      has_facility_specialization: v => T('Tesis: {0}', nameOfField(v)), has_scientist_specialization: v => T('Bilim insanı: {0}', nameOfField(v)), has_scientist_level: v => `${nameOfField(get(v, 'specialization', ''))} ${SIGN[(find(v, 'level') || {}).op] || ''} ${get(v, 'level', '')}`,
      has_done_agency_upgrade: v => T('Teşkilat geliştirmesi: {0}', plain(localOf(tag, v))), agency_upgrade_number: (v, c, op) => `${T('Teşkilat geliştirmesi sayısı')} ${SIGN[op] || op} ${v}`,
      has_faction_goal: v => T('İttifak hedefi: {0}', nameOfAim(v)), has_completed_faction_goal: v => T('Biten ittifak hedefi: {0}', nameOfAim(v)), has_active_rule: v => T('İttifak kuralı: {0}', nameOfRule(v)), has_trait: v => T('Özellik: {0}', text(v) || v), is_character: v => T('Kişi: {0}', personName(v)),
      date: (v, c, op) => (op === '<' || op === '<=' ? T('{0} öncesi', showDate(dayOf(v))) : T('{0} sonrası', showDate(dayOf(v)))),
      has_completed_focus: v => T('Biten odak: {0}', plain(focusName(v))), has_government: (v, c) => T('Yönetim: {0}', scopeKey(v) ? nameOf(v, c) : ideologyName(groupOf(v))), has_idea: v => `${T('Milli Ruh')}: ${words(v).map(ideaName).join(', ')}`,
      has_war_with: (v, c) => T('Savaştığı ülke: {0}', nameOf(v, c)), is_in_faction_with: (v, c) => T('Aynı ittifakta: {0}', nameOf(v, c)), country_exists: (v, c) => T('Ülke var: {0}', nameOf(v, c)), is_subject_of: (v, c) => T('Bağlı olduğu ülke: {0}', nameOf(v, c)), is_puppet_of: (v, c) => T('Bağlı olduğu ülke: {0}', nameOf(v, c)),
      tag: (v, c) => T('Ülke: {0}', nameOf(v, c)), original_tag: (v, c) => T('Ülke: {0}', nameOf(v, c)), owns_state: (v, c) => T('Sahip olduğu eyalet: {0}', nameOf(v, c)), controls_state: (v, c) => T('Kontrol ettiği eyalet: {0}', nameOf(v, c)), has_full_control_of_state: (v, c) => T('Kontrol ettiği eyalet: {0}', nameOf(v, c)),
      has_country_flag: v => `flag ${isList(v) ? get(v, 'flag', '') : v}`, has_global_flag: v => `global flag ${isList(v) ? get(v, 'flag', '') : v}`, has_tech: v => T('Teknoloji: {0}', words(v).map(x => text(x) || x).join(', ')), has_dlc: v => `DLC: ${v}`,
      has_country_leader: v => T('Lider: {0}', isList(v) ? words([v.find(e => ['name', 'character', 'ideology'].includes(e.k)) || { v: '?' }])[0] : v), custom_trigger_tooltip: (v, c) => text(get(v, 'tooltip', ''), c) || get(v, 'tooltip', ''),
      power_balance_value: v => `${text(get(v, 'id', '')) || get(v, 'id', '')} ${SIGN[(find(v, 'value') || {}).op] || ''} ${T('%{0}', num(Number(get(v, 'value', '0')) * 100, 0))}`,
      is_power_balance_in_range: v => `${text(get(v, 'id', '')) || get(v, 'id', '')} ${SIGN[(find(v, 'range') || {}).op] || ''} ${text(get(v, 'range', '')) || get(v, 'range', '')}`, has_power_balance: v => { const id = isList(v) ? get(v, 'id', '') : v; return text(id) || id; },
      has_equipment: (v, c) => `${T('Stok')}: ${(v || []).filter(e => e.k).map(e => `${gearName(e.k)} ${SIGN[e.op] || e.op} ${e.v}`).join(', ')}`,
      has_army_size: v => `${T('Tümen')} ${SIGN[(find(v, 'size') || {}).op] || ''} ${get(v, 'size', '')}`, num_divisions: (v, c, op) => `${T('Tümen')} ${SIGN[op] || op} ${v}`,
      not_already_hired_except_as: () => T('Başka bir görevi yok'), num_of_available_civilian_factories: (v, c, op) => `${T('Boş sivil fabrika')} ${SIGN[op] || op} ${v}`,
      has_opinion: (v, c) => T('{0} ile ilişki: {1}', nameOf(get(v, 'target', ''), c), `${SIGN[(find(v, 'value') || {}).op] || ''} ${get(v, 'value', '')}`), has_decision: v => T('Karar: {0}', text(v) || v),
    };
    // One condition in words.
    function explain(e, c) {
      try { const t = explained(e, c); return UNREADABLE.test(t) ? source(e) : t; } catch (_) { return source(e); }
    }
    function explained(e, c) {
      const { k, v, op } = e;
      if (k === 'check_variable' && isList(v)) {
        const named2 = (x) => String(x).replace(/\^num$/, ` (${T('adet')})`), whole = get(v, 'var'), tests = whole === undefined ? v.filter(x => x.k && x.k !== 'tooltip') : [{ k: whole, op: SIGN[get(v, 'compare')] ? get(v, 'compare') : '>=', v: get(v, 'value', '0') }];
        return tests.map(x => { const n = constant(x.v, c); return `${text(x.k) || named2(x.k)} ${SIGN[x.op] || x.op} ${typeof n === 'number' ? num(n) : named2(x.v)}`; }).join(', ');
      }
      if (YES_NO[k]) return YES_NO[k][v === 'no' ? 1 : 0];
      if (LEVEL[k]) { const n = constant(v, c); return `${LEVEL[k][0]} ${SIGN[op] || op} ${typeof n === 'number' ? (LEVEL[k][1] === 100 ? T('%{0}', num(n * 100, 1)) : num(n)) : num(n)}`; }
      if (SAY[k]) return SAY[k](v, c, op);
      if (ideologies.includes(k)) return `${T('{0} desteği', ideologyName(k))} ${SIGN[op] || op} ${T('%{0}', num(Number(v) * 100, 1))}`;
      if (BUILDING_KEYS.has(k) && !isList(v)) return `${buildingName(k)} ${SIGN[op] || op} ${v}`;
      if (k === 'NOT') return T('Değil: {0}', v.map(x => explain(x, c)).join(', '));
      if (k === 'OR') return v.map(x => explain(x, c)).join(T(' VEYA '));
      if (k === 'AND') return v.map(x => explain(x, c)).join(', ');
      if (isList(v) && scopeKey(k)) return `${nameOf(k, c)}: ${v.map(x => explain(x, c)).join(', ')}`;
      if (play.triggers[k] !== undefined) return text(k) || k.replace(/_/g, ' ');
      return source(e);
    }
    // Conditions with their answer now: [{ t, ok, kids, id }]; `id` names an answer the player can give.
    function judge(ast, c = self()) {
      const out = [];
      for (const e of ast || []) {
        if (!e.k || e.k === 'tooltip') continue;
        const { k, v } = e, ok = condition(e)(c);
        const group = { OR: T('En az biri:'), AND: T('Hepsi:'), NOT: T('Hiçbiri olmamalı:'), hidden_trigger: '' }[k];
        if (k === 'hidden_trigger') continue;
        if (k === 'if' && isList(v)) {
          const arm = armsOf(v).find(a => conditions(a.limit)(c) !== false);
          if (arm && arm.limit.length) out.push({ t: T('Şu koşulla: {0}', arm.limit.map(x => explain(x, c)).join(', ')), ok, kids: judge(conditions(arm.limit)(c) === null ? arm.limit : arm.body, c) });
          else if (arm) out.push(...judge(arm.body, c));
          continue;
        }
        if (group && isList(v)) {
          if (k === 'NOT' && v.length === 1 && !isList(v[0].v)) { out.push({ t: T('Değil: {0}', explain(v[0], c)), ok, id: unknown.has(`${c.s}|${source(v[0])}`) || `${c.s}|${source(v[0])}` in W.as ? `${c.s}|${source(v[0])}` : undefined, flip: true }); continue; }
          out.push({ t: group, ok, kids: judge(v, c), none: k === 'NOT' });
          continue;
        }
        const to = isList(v) && !TRIGGERS[k] && scopeKey(k), s = to ? to(c) : undefined;
        if (to && s !== undefined && s !== null && (typeof s === 'string' || stateOf(s))) { out.push({ t: `${scopeName(s)}:`, ok, kids: judge(v, into(c, s)) }); continue; }
        const list = isList(v) && listKey(k, ['any_', 'all_'], v);
        if (list) { out.push({ t: `${listName(list[0], k)}: ${v.map(x => explain(x, c)).join(', ')}`, ok }); continue; }
        const id = `${c.s}|${source(e)}`;
        out.push({ t: explain(e, c), ok, id: ok === null || id in W.as ? id : undefined });
      }
      return out;
    }

    /* ----- what the page uses */

    const portrait = (id) => { const p = get(parse(play.characters[id] || ''), 'portraits', []), set = [get(p, 'civilian', []), get(p, 'army', []), get(p, 'navy', [])]; for (const s of set) for (const size of ['small', 'large']) { const x = get(s, size); if (x) return x; } return ''; };
    function jobView(i) {
      const s = jobState(i);
      return {
        id: i.id, name: ideaName(i.id), desc: text(`${i.id}_desc`), cost: jobCost(i), state: s, law: i.law, person: i.person, picture: get(i.ast, 'picture', i.id), portrait: i.person ? portrait(i.person) : '', until: country(tag).ideas[i.id] || 0,
        traits: i.traits.map(t => text(t) || t), lines: describeIdea(i.id), removal: i.removal, fixed: i.law || i.stays || i.removal < 0,
      };
    }
    function resourceList(all = resourcesOf(tag)) {
      const c = country(tag), free = supplies();
      for (const w of lineWork(c)) for (const r in w.g.res) free[r] = (free[r] || 0) - w.g.res[r] * w.n;
      return [...new Set([...resourceNames, ...Object.keys(all), ...Object.keys(free)])].map(id => ({ id, name: resourceName(id), n: all[id] || 0, free: free[id] || 0, imports: c.imp[id] || 0, more: spareFactories(tag) > 0 && (c.imp[id] || 0) * perTrade() < market(id) }));
    }
    // How long a building takes with the factories that are free; null when there are none.
    const kindName = (cat) => plain(text(cat) || SIZES[cat] || String(cat).replace(/_/g, ' '));
    const buildDays = (b, id, q) => { const n = Math.min(PER_PROJECT, spareFactories(tag)); return n > 0 ? Math.ceil(buildCost(b, id, q) / (n * buildSpeed(b, id))) : null; };
    const priceOf = (g) => Object.entries(g.res).map(([r, n]) => ({ name: resourceName(r), n }));
    // The names that no table knows, with what they come from and the name that was probably meant.
    // `real`: the language has it, it is only not simulated here.
    let strangers = null, strangersAt = -1;
    // How far a word of the mod is simulated: 'full', 'near' (much like the game), 'shown' (told, without a consequence),
    // 'asked' (the player answers), 'none', 'unknown' (no word of the game).
    function grade(kind, word) {
      const name = kind === 'effect' ? spelt(word, EFFECTS, play.effects || NOTHING) : kind === 'trigger' ? spelt(word, TRIGGERS, play.triggers || NOTHING) : word;
      if (kind === 'modifier') return !ACTING.has(name) && !ACTING_KINDS.test(name) ? 'none' : ROUGHLY.test(name) ? 'near' : 'full';
      if (kind === 'moment') return HEARD.has(name.replace(/_[A-Z][A-Z0-9]{2}$/, '')) ? 'full' : 'none';
      if (kind === 'effect') return NOTED.has(name) ? 'shown' : SILENT.has(name) || EFFECTS[name] || WORDS.has(name.toLowerCase()) || /^(?:(?:global_)?every|random)_/.test(name) && !OTHER_EFFECTS.has(name) ? 'full' : OTHER_EFFECTS.has(name) ? 'none' : 'unknown';
      if (TRIGGERS[name]) return 'full';  // also where the list of the others still names it
      return WORDS.has(name.toLowerCase()) ? 'full' : OTHER_TRIGGERS.has(name) ? 'asked' : BUILDING_KEYS.has(name) || ideologies.includes(name) || /^(?:any|all)_/.test(name) ? 'full' : 'unknown';
    }
    const WORDS = new Set('and or not if else else_if limit hidden_trigger hidden_effect custom_trigger_tooltip custom_override_tooltip count_triggers random random_list effect_tooltip while_loop_effect for_loop_effect for_each_loop for_each_scope_loop meta_effect meta_trigger capital_scope any_of all_of any_of_scopes all_of_scopes random_scope_in_array break'.split(' '));
    function strangeNames() {
      if (strangersAt === strange.size) return strangers;
      const said = play.words || {};  // the names in the documentation of the game, when it is installed
      const effectNames = [...Object.keys(EFFECTS), ...SILENT, ...NOTED, ...OTHER_EFFECTS, ...(said.effect || NONE), ...Object.keys(play.effects || {})];
      const triggerNames = [...Object.keys(TRIGGERS), ...OTHER_TRIGGERS, ...(said.trigger || NONE), ...Object.keys(play.triggers || {})];
      strangersAt = strange.size;
      return strangers = [...strange.values()].map((x) => {
        const own = x.kind === 'effect' ? EFFECTS : TRIGGERS, other = x.kind === 'effect' ? OTHER_EFFECTS : OTHER_TRIGGERS, real = other.has(x.key) || (said[x.kind] || NONE).includes(x.key) || Boolean(own[x.key]) || (x.kind === 'trigger' && BUILDING_KEYS.has(x.key));
        // A condition among the effects or the other way round: the game skips it.
        const misplaced = !real && (x.kind === 'effect' ? Boolean(TRIGGERS[x.key]) || OTHER_TRIGGERS.has(x.key) : Boolean(EFFECTS[x.key]) || OTHER_EFFECTS.has(x.key));
        let near = '', best = x.key.length < 6 ? 1 : x.key.length < 12 ? 2 : 3;
        if (!real && !misplaced) for (const name of x.kind === 'effect' ? effectNames : triggerNames) { const d = lettersApart(x.key, name, best); if (d < best || (d === best && !near)) { best = d; near = name; } }
        return { ...x, from: [...x.from], real, misplaced, near };
      });
    }
    /* What of the mod a game can touch in this country, and what this one has touched: every focus, every choice of an
       event, every decision. Laid over each other, the games and scenarios show what nobody has tried yet. */
    const asksFor = (e) => !e.hidden && e.options.length > 0;  // a hidden event is never shown, so nothing of it is chosen
    // The other trees that a script of this country can load. The mod may have a hundred more, for other countries.
    const loadable = () => Object.keys(data.woods || NOTHING).filter(id => id !== ours.id && (!play.loads || play.loads.includes(id)));
    function withinReach() {
      const woods = loadable().flatMap(id => data.woods[id].focuses), { fixed, seek } = (usableDecisions(), usables.get(tag)), list = [];
      for (const f of new Set([...grove().focuses, ...woods])) list.push({ key: `focus:${f.id}`, kind: 'focus', id: f.id, name: plain(f.title) });
      for (const id of events.keys()) {
        const e = eventOf(id), name = eventName(id);
        if (!asksFor(e)) list.push({ key: `event:${id}`, kind: 'event', id, name });
        else e.options.forEach((o, i) => list.push({ key: `event:${id}:${i}`, kind: 'event', id, pick: i, name: e.options.length > 1 ? `${name} · ${i + 1}` : name }));
      }
      for (const d of new Map([...fixed, ...seek].map(x => [x.key, x])).values()) list.push({ key: `decision:${d.key}`, kind: 'decision', id: d.id, name: plain(text(d.key) || d.key) });
      return list;
    }
    function touched() {
      const out = new Set(Object.keys(country(tag).done).map(id => `focus:${id}`));
      for (const id in W.fired) if (events.has(id) && !asksFor(eventOf(id))) out.add(`event:${id}`);
      for (const [, k, id, i] of W.hist2) if (k === 'e') out.add(`event:${id}:${i}`); else if (k === 'd') out.add(`decision:${id.split('@')[0]}`);
      return [...out];
    }
    // A decision that looks for its targets, with the first one it finds; one that fits today comes first.
    const firstTarget = (d) => targetsOf(d, tag)[0] || (d.who(self()) || NONE).filter(s => s !== tag).slice(0, 1).map(s => decisionOf(`${d.key}@${s}`))[0];
    // Everything that can happen in this country, one by one: { from, run }.
    function everyDeed() {
      const list = [];
      const woods = loadable().flatMap(id => woodland(id).focuses);
      for (const f of [...grove().focuses, ...woods]) {
        list.push({ from: `focus:${f.id}`, run: () => f.reward(self()) });
        if (f.select !== nothing) list.push({ from: `focus:${f.id}`, run: () => f.select(self()) });
        if (f.skipped !== nothing) list.push({ from: `focus:${f.id}`, run: () => f.skipped(self()) });
      }
      const found = (d) => { const t = firstTarget(d); return t ? [t] : []; };
      for (const d of [...decisions.values(), ...[...seekers.values()].flatMap(found)]) for (const part of ['run', 'end', 'fail', 'stop']) if (d[part] !== nothing) list.push({ from: `decision:${d.key}`, run: () => d[part](at(d)) });
      for (const id of events.keys()) {
        const e = eventOf(id), c = () => new Ctx(e.type === 'state_event' ? country(tag).cap || tag : tag, tag, tag, null);
        if (e.now !== nothing) list.push({ from: `event:${id}`, run: () => e.now(c()) });
        for (const o of e.options) if (o.run !== nothing) list.push({ from: `event:${id}`, run: () => o.run(c()) });
      }
      const also = (from, run, args) => { if (run !== nothing) list.push({ from, run: () => run(args()) }); };
      for (const id of orgsOf(tag)) {
        const d = orgOf(id);
        for (const k in d.on) also(`org:${id}`, d.on[k], () => orgScope(tag, id));
        for (const x of d.traits.values()) also(`org:${id}`, x.done, () => orgScope(tag, id));
        for (const p of policiesOf(tag, id)) for (const k of ['start', 'end']) also(`policy:${p}`, policyOf(p)[k], () => orgScope(tag, id));
      }
      for (const id of projectsOf(tag)) {
        const d = projectOf(id), make = () => { const spec = facilities(tag, d.spec)[0]; return { id, s: spec ? spec[0] : country(tag).cap || ownedBy(tag)[0] || 0, m: scientistsOf(tag)[0] || newScientist(tag, {}) }; };
        for (const out of [d.out, ...d.prizes.flatMap(p => p.options.map(o => o.out))]) if (out.land !== nothing || out.state !== nothing || out.man !== nothing) list.push({ from: `project:${id}`, run: () => deliver(tag, out, make()) });
      }
      for (const u of upgradesKnown.values()) for (const l of u.levels) also(`upgrade:${u.id}`, l.done, () => self());
      for (const w of aims.values()) for (const k of ['end', 'stopped', 'begin', 'leave']) also(`goal:${w.id}`, w[k], () => self());
      for (const m of motions.values()) for (const k of ['sent', 'done', 'denied']) also(`motion:${m.id}`, m[k], () => motionScope(tag, living().find(t => t !== tag) || tag));
      return list;
    }

    // What a command changed, for the command line: `look` before it and `changes` after it.
    const look = () => JSON.parse(JSON.stringify({ c: W.c, s: W.s, fac: W.fac, gf: W.gf, gv: W.gv, threat: W.threat, q: W.q, ask: W.ask }));
    function thingChanges(say, t, a, b, oldFac) {
      const plus = (x, y, tell2) => { for (const k in y || NOTHING) if (!(k in (x || NOTHING))) say(`+ ${tell2(k)}`); for (const k in x || NOTHING) if (!(k in (y || NOTHING))) say(`− ${tell2(k)}`); };
      for (const id in b.org || NOTHING) {
        const x = (a.org || NOTHING)[id] || NO_ORG, y = b.org[id], name = plain(orgName(t, id)), d = orgOf(id);
        plus(x.t, y.t, k => `${name}: ${plain(localOf(t, (d.traits.get(k) || { key: k }).key))}`);
        if (x.z !== y.z) say(`${name}: ${T('Boy')} ${x.z} → ${y.z}`);
        if (Math.round(x.f) !== Math.round(y.f)) say(`${name}: ${T('Fon')} ${num(x.f)} → ${num(y.f)}`);
        if (x.pol !== y.pol) say(`${name}: ${T('Politika')} ${y.pol ? plain(localOf(t, policyOf(y.pol).key)) : '−'}`);
        plus(x.fl, y.fl, k => `${name}: flag ${k}`);
        for (const k in y.b) if (x.b[k] !== y.b[k]) say(`${name}: ${ORG_STATS[k] ? STAT_NAMES[k] : k} → ${num(y.b[k])}`);
      }
      const p = a.spj || NO_LAB, q = b.spj || NO_LAB;
      plus(p.done, q.done, k => T('Özel proje: {0}', plain(projectName(t, k))));
      for (const k in q.pts) if ((p.pts[k] || 0) !== q.pts[k]) say(`${T('Buluş puanı')}, ${plain(text(k) || k)}: ${num(p.pts[k] || 0)} → ${num(q.pts[k])}`);
      if (!(a.spy && a.spy.d) && b.spy && b.spy.d) say(`+ ${T('İstihbarat teşkilatı')}`);
      for (const k in (b.spy || NOTHING).up || NOTHING) if ((((a.spy || NOTHING).up || NOTHING)[k] || 0) !== b.spy.up[k]) say(`${plain(localOf(t, k))}: ${((a.spy || NOTHING).up || NOTHING)[k] || 0} → ${b.spy.up[k]}`);
      for (const k in b.chr || NOTHING) { const x = (a.chr || NOTHING)[k] || NO_PERSON, y = b.chr[k], name = thingName(thing('man', t, k)); plus(x.t, y.t, z => `${name}: ${text(z) || z}`); plus(x.fl, y.fl, z => `${name}: flag ${z}`); for (const z in y.sci || NOTHING) { const was = (x.sci || skillsOf(k).of || NOTHING)[z] ?? 1; if (was !== y.sci[z]) say(`${name}: ${plain(text(z) || z)} ${was} → ${y.sci[z]}`); } }
      if ((a.gb || NONE).length < (b.gb || NONE).length) for (const l of b.gb.slice((a.gb || NONE).length)) say(`+ ${statLine(l[1], l[2], gearWord(l[0])).t}`);
      const f = W.fac[b.fac], g = oldFac[b.fac] || NOTHING;
      if (f && f.lead === t) {
        plus(g.g, f.g, k => T('İttifak hedefi: {0}', plain(localOf(t, (aims.get(k) || { key: k }).key))));
        for (const k in f.g || NOTHING) if (f.g[k].ok && !((g.g || NOTHING)[k] || NOTHING).ok) say(T('İttifak hedefi tamamlandı: {0}', plain(localOf(t, (aims.get(k) || { key: k }).key))));
        for (const k in f.r || NOTHING) if ((g.r || NOTHING)[k] !== f.r[k]) say(T('İttifak kuralı: {0}', plain(localOf(t, (pactRules.get(f.r[k]) || { key: f.r[k] }).key))));
      }
    }
    // near: the countries and states to look at, when it is known that nothing else has changed.
    function changes(old, near = null) {
      const out = [], keys = (a, b) => [...new Set([...Object.keys(a || {}), ...Object.keys(b || {})])];
      const show = (x) => (isList(x) ? `[${x.length}]` : typeof x === 'number' ? num(x) : x === true ? T('Evet') : x === false ? T('Hayır') : String(x)), percent = (x) => T('%{0}', num(x * 100)), whole = (x) => Math.round(x).toLocaleString('en-US');
      const list = (say, name, a, b, label = (x) => x) => { for (const k of keys(a, b)) { const was = Boolean((a || {})[k] !== undefined), is = (b || {})[k] !== undefined; if (was !== is) say(`${is ? '+' : '−'} ${name}: ${label(k)}`); } };
      const values = (say, a, b, mark = '') => { for (const k of keys(a, b)) if (JSON.stringify((a || {})[k]) !== JSON.stringify((b || {})[k])) say(`${mark}${k}: ${show((a || {})[k] ?? 0)} → ${(b || {})[k] === undefined ? '−' : show(b[k])}`); };
      const asKeys = (l) => Object.fromEntries((l || []).map(x => [x, 1]));
      const flagsMoved = (say, a, b) => { for (const k in b || NOTHING) if (a && a[k] && (a[k].v !== b[k].v || (a[k].u || 0) !== (b[k].u || 0))) say(`flag ${k}: ${a[k].v !== b[k].v ? `${show(a[k].v)} → ${show(b[k].v)}` : b[k].u ? T('{0} gün kaldı', b[k].u - W.day) : T('süresiz')}`); };
      for (const t of near ? near.c : Object.keys(W.c)) {
        if (!old.c[t] && W.c[t].was) { out.push(T('Yeni ülke: {0}, {1} eyalet, {2} tümen', countryName(t), ownedBy(t).length, Object.values(W.c[t].arm).reduce((n, x) => n + sizeOf(x), 0))); continue; }
        const a = old.c[t] || JSON.parse(JSON.stringify(blank(t))), b = W.c[t], say = (s) => out.push(t === tag ? s : `${countryName(t)}: ${s}`);
        const move = (name, x, y, how = num) => { if (Math.abs((y || 0) - (x || 0)) > 1e-9) say(`${name}: ${how(x || 0)} → ${how(y || 0)}`); };
        move(T('Politik Güç'), a.pp, b.pp); move(T('Temel istikrar'), a.st, b.st, percent); move(T('Temel savaş desteği'), a.ws, b.ws, percent); move(T('İnsan Gücü'), a.mp, b.mp, whole);
        move(T('Komuta gücü'), a.cp, b.cp); [T('Kara Tecrübesi'), T('Deniz Tecrübesi'), T('Hava Tecrübesi')].forEach((name, i) => move(name, a.xp[i], b.xp[i])); move(T('Araştırma yuvası'), a.slots, b.slots); move(T('Yakıt'), a.fu, b.fu, whole);
        if (a.gov !== b.gov) say(`${T('Yönetim')}: ${ideologyName(a.gov)} → ${ideologyName(b.gov)}`);
        for (const g of keys(a.pop, b.pop)) move(ideologyName(g), (a.pop[g] || 0) / 100, (b.pop[g] || 0) / 100, percent);
        if (a.cos !== b.cos) say(T('Yeni ülke adı: {0}', countryName(t)));
        if (JSON.stringify(a.leads) !== JSON.stringify(b.leads)) say(T('Ülkenin lideri değişti'));
        list(say, T('milli ruh'), a.ideas, b.ideas, ideaName); list(say, T('dinamik modifier'), a.dyn, b.dyn, id => text(id) || id); list(say, T('biten odak'), a.done, b.done, focusName); list(say, T('teknoloji'), a.tech, b.tech, id => text(id) || id);
        thingChanges(say, t, a, b, old.fac || NOTHING);
        list(say, 'flag', a.fl, b.fl); flagsMoved(say, a.fl, b.fl); list(say, T('savaş'), asKeys(a.wars), asKeys(b.wars), countryName);
        for (const id in b.ideas) if (id in a.ideas && a.ideas[id] !== b.ideas[id]) say(b.ideas[id] ? T('{0}: {1} gün kaldı', ideaName(id), b.ideas[id] - W.day) : T('{0}: süresiz', ideaName(id)));
        if (a.cap !== b.cap && stateOf(b.cap)) say(`${T('Başkent')}: ${stateOf(a.cap) ? plain(stateName(a.cap)) : '−'} → ${plain(stateName(b.cap))}`);
        const x = t === tag ? old : a.mind || NOTHING, y = t === tag ? W : b.mind || NOTHING, titled = (id) => (decisionOf(id) ? plain(decisionName(decisionOf(id), t)) : id);
        if (x.mis || t !== tag) {
          list(say, T('görev'), x.mis, y.mis, titled); list(say, T('karar'), x.dec, y.dec, titled); list(say, T('açılan odak'), x.open, y.open, id => focusName(id, t));
          for (const id in y.mis || NOTHING) if (x.mis && id in x.mis && x.mis[id] !== y.mis[id]) say(T('{0}: {1} gün kaldı', titled(id), y.mis[id] - W.day));
        }
        const TIES = { truce: T('ateşkes'), guarantee: T('garanti'), pact: T('saldırmazlık paktı'), access: T('askeri geçiş'), wargoal: T('savaş gerekçesi') }, plainOnly = (v) => Object.fromEntries(Object.entries(v || {}).filter(([k]) => !k.includes('@')));
        values(say, plainOnly(a.v), plainOnly(b.v));
        for (const k of keys(a.v, b.v)) { const [kind, x] = k.split('@'); if (x && TIES[kind] && (k in a.v) !== (k in b.v)) say(`${k in b.v ? '+' : '−'} ${TIES[kind]}: ${countryName(x)}`); }
        values(say, a.rul, b.rul); move(T('Meşruiyet'), a.leg || 0, b.leg || 0); list(say, T('ambargo'), a.emb, b.emb, countryName);
        for (const x of keys(a.col, b.col)) if ((a.col || {})[x] !== (b.col || {})[x]) say(T('{0} ile iş birliği: {1}', countryName(x), `%${Math.round(((b.col || {})[x] || 0) * 100)}`)); move(T('Atom bombası'), a.nuk, b.nuk); list(say, T('teknoloji paylaşımı'), asKeys(a.grp), asKeys(b.grp)); list(say, T('ilişki modifier'), a.rel, b.rel);
        for (const k of keys(a.stock, b.stock)) move(gearName(k), a.stock[k], b.stock[k], whole);
        for (const k of keys(a.div, b.div)) if (JSON.stringify(a.div[k]) !== JSON.stringify(b.div[k])) { say(T('Tümenler değişti')); break; }
        for (const k of keys(a.op, b.op)) if (JSON.stringify(a.op[k]) !== JSON.stringify(b.op[k])) say(T('{0} ile ilişki değişti', countryName(k)));
        const asked = (l) => (l || NONE).reduce((o, q) => { const k = `${buildingName(q.b)} (${plain(stateName(q.s))})`; o[k] = (o[k] || 0) + q.n; return o; }, {}), [was, is] = [asked(a.que), asked(b.que)];
        for (const k of Object.keys(is)) if (is[k] > (was[k] || 0)) say(T('inşaata eklendi: {0} ×{1}', k, is[k] - (was[k] || 0)));
        if (a.fac !== b.fac) say(b.fac ? T('Bir ittifaka katıldı') : T('İttifaktan ayrıldı'));
        if (a.lord !== b.lord) say(b.lord ? T('Kukla oldu: {0}', countryName(b.lord)) : T('Bağımsız oldu'));
        if (a.bon.length < b.bon.length) say(T('Araştırma bonusu'));
        for (const id of keys(a.men, b.men)) if (a.men[id] !== b.men[id]) say(`${b.men[id] === 1 ? '+' : '−'} ${T('karakter')}: ${text(id) || id}`);
      }
      for (const id of near ? near.s : Object.keys(W.s)) {
        const n = Number(id), a = old.s[id] || baseStates.get(n), b = W.s[id], say = (s) => out.push(`${stateName(n)}: ${s}`);
        if (!a) continue;
        if (a.owner !== b.owner) say(`${countryName(a.owner)} → ${countryName(b.owner)}`);
        if ((a.con || a.owner) !== (b.con || b.owner) && b.con) say(T('işgal eden: {0}', countryName(b.con)));
        for (const k of keys(a.b, b.b)) if (!(yards.get(k) || NOTHING).prov && (a.b[k] || 0) !== (b.b[k] || 0)) say(`${buildingName(k)}: ${a.b[k] || 0} → ${b.b[k] || 0}`);
        if (a.pb !== b.pb) for (const p of keys(a.pb, b.pb)) for (const k of keys((a.pb || {})[p], (b.pb || {})[p])) { const [x, y] = [inProvince(a, k, p), inProvince(b, k, p)]; if (x !== y) say(`${buildingName(k)} (${T('il {0}', p)}): ${x} → ${y}`); }
        for (const k of keys(a.dm, b.dm)) if (harm(a, k) !== harm(b, k)) say(`${T('Hasar')}, ${buildingName(k.split('@')[0])}: ${num(harm(a, k))} → ${num(harm(b, k))}`);
        if (a.cat !== b.cat) say(`${T('Kategori')}: ${kindName(a.cat)} → ${kindName(b.cat)}`);
        if ((a.vp || 0) !== (b.vp || 0)) say(`${T('Zafer puanı')}: ${a.vp || 0} → ${b.vp || 0}`);
        for (const k of keys(a.rg, b.rg)) if ((a.rg || {})[k] !== (b.rg || {})[k]) say(b.rg && b.rg[k] ? T('kaynak hakkı {0}: {1}', countryName(b.rg[k]), k === '*' ? T('hepsi') : resourceName(k)) : T('kaynak hakkı kalktı'));
        list(say, T('dinamik modifier'), a.dyn, b.dyn, x => text(x) || x);
        const added = (b.sm || NONE).filter(x => !(a.sm || NONE).some(y => JSON.stringify(y) === JSON.stringify(x)));
        for (const [what] of added) for (const l of describeModifiers(isList(what) ? what.map(([k, n]) => ({ k, v: String(n) })) : NONE)) say(`+ ${l.t}`);
        if ((a.sm || NONE).length > (b.sm || NONE).length) say(T('eyalet değiştiricisi kalktı'));
        for (const p of keys(a.pm, b.pm)) list(say, T('il {0}', p), (a.pm || {})[p], (b.pm || {})[p], x => text(x) || x);
        if (a.law !== b.law) say(`${T('İşgal yasası')}: ${text(b.law || '') || b.law || T('varsayılan')}`);
        for (const k of keys(a.r, b.r)) if (((a.r || {})[k] || 0) !== ((b.r || {})[k] || 0)) say(`${resourceName(k)}: ${num((a.r || {})[k] || 0)} → ${num((b.r || {})[k] || 0)}`);
        if ((a.mp || 0) !== (b.mp || 0)) say(`${T('Nüfus')}: ${whole(a.mp || 0)} → ${whole(b.mp || 0)}`);
        list(say, T('ulusal toprak'), asKeys(a.cores), asKeys(b.cores), countryName); list(say, T('hak iddiası'), asKeys(a.clm), asKeys(b.clm), countryName); list(say, 'flag', a.fl, b.fl); flagsMoved(say, a.fl, b.fl); values(say, a.v, b.v);
        for (const [k, name] of [['cmp', T('Uyum')], ['rst', T('Direniş')]]) if ((a[k] || 0) !== (b[k] || 0)) say(`${name}: ${num(a[k] || 0)} → ${num(b[k] || 0)}`);
        if (Boolean(a.dmz) !== Boolean(b.dmz)) say(b.dmz ? T('Silahsız bölge') : T('Silahsız bölge değil'));
        if (a.slots !== b.slots) say(`${T('Yapı yeri')}: ${a.slots} → ${b.slots}`);
      }
      const all2 = (s) => out.push(s), only = (box) => (near && near.gv ? Object.fromEntries(near.gv.filter(k => k in box).map(k => [k, box[k]])) : box);
      list(all2, 'global flag', old.gf, W.gf); flagsMoved(all2, old.gf, W.gf);
      values(all2, only(old.gv), only(W.gv), 'global.');
      if (old.tgt) for (const k of keys(old.tgt, W.tgt)) if (old.tgt[k] !== W.tgt[k]) out.push(`${T('hedef')} ${k}: ${old.tgt[k] === undefined ? '−' : plain(scopeName(old.tgt[k]))} → ${W.tgt[k] === undefined ? '−' : plain(scopeName(W.tgt[k]))}`);
      if (Math.abs(old.threat - W.threat) > 1e-9) out.push(`${T('Dünya gerginliği')}: ${T('%{0}', num(old.threat))} → ${T('%{0}', num(W.threat))}`);
      const waiting = new Set(old.q.map(j => JSON.stringify(j)));
      for (const j of W.q) if (!waiting.has(JSON.stringify(j))) out.push(T('{0} gün sonra event: {1}', Math.max(0, Math.floor(j.at / 24) - W.day), eventName(j.id)));
      if (W.ask.length > old.ask.length) out.push(T('Cevap bekleyen event: {0}', eventName(W.ask[W.ask.length - 1].id)));
      return out;
    }

    // What has changed since `old`, as the questions of a scenario that would notice if it were otherwise.
    function expect(old) {
      const out = [], a = old.c[tag] || blank(tag), b = country(tag), added = (x, y, line, gone) => { for (const k in y || NOTHING) if (!(x && k in x)) out.push(`? ${line(k)}`); if (gone) for (const k in x || NOTHING) if (!(y && k in y)) out.push(`?! ${line(k)}`); };
      added(a.ideas, b.ideas, k => `has_idea = ${k}`, true);
      added(a.fl, b.fl, k => `has_country_flag = ${k}`, true);
      added(old.gf, W.gf, k => `has_global_flag = ${k}`, true);
      added(a.tech, b.tech, k => `has_tech = ${k}`);
      added(a.dyn, b.dyn, k => `has_dynamic_modifier = { modifier = ${k} }`, true);
      for (const id in b.men) if (b.men[id] === 1 && a.men[id] !== 1) out.push(`? has_character = ${id}`);
      for (const k in b.v) if (!k.includes('@') && typeof b.v[k] === 'number' && b.v[k] !== (a.v || NOTHING)[k]) out.push(...(round2(b.v[k]) === b.v[k] ? [`? check_variable = { ${k} = ${b.v[k]} }`] : [`? check_variable = { ${k} > ${round2(b.v[k] - 0.01)} }`, `? check_variable = { ${k} < ${round2(b.v[k] + 0.01)} }`]));
      for (const t of b.wars) if (!a.wars.includes(t)) out.push(`? has_war_with = ${t}`);
      if (a.gov !== b.gov) out.push(`? has_government = ${b.gov}`);
      if (a.fac !== b.fac) out.push(b.fac ? '? is_in_faction = yes' : '? is_in_faction = no');
      for (const id in b.org || NOTHING) added(((a.org || NOTHING)[id] || NOTHING).t, b.org[id].t, k => `mio:${id} = { is_mio_trait_completed = ${k} }`);
      added((a.spj || NOTHING).done, (b.spj || NOTHING).done, k => `is_special_project_completed = sp:${k}`);
      if (b.spy && b.spy.d && !(a.spy && a.spy.d)) out.push('? has_intelligence_agency = yes');
      for (const k in (b.spy || NOTHING).up || NOTHING) if (b.spy.up[k] >= upgradeTop(k) && b.spy.up[k] !== ((a.spy || NOTHING).up || NOTHING)[k]) out.push(`? has_done_agency_upgrade = ${k}`);
      for (const k in b.chr || NOTHING) added(((a.chr || NOTHING)[k] || NOTHING).fl, b.chr[k].fl, x => `${k} = { has_character_flag = ${x} }`);
      if (W.fac[b.fac]) for (const k in W.fac[b.fac].g || NOTHING) { const was = (((old.fac || NOTHING)[b.fac] || NOTHING).g || NOTHING)[k]; if (!was) out.push(`? has_faction_goal = ${k}`); if (W.fac[b.fac].g[k].ok && !(was || NOTHING).ok) out.push(`? has_completed_faction_goal = ${k}`); }
      if (Math.abs(b.pp - a.pp) >= 1) out.push(`? has_political_power > ${Math.floor(b.pp) - 1}`);
      b.xp.forEach((n, i) => { if (n - a.xp[i] >= 1) out.push(`? has_${['army', 'navy', 'air'][i]}_experience > ${Math.floor(n) - 1}`); });
      if (b.st > a.st + 0.001 || b.st < a.st - 0.001) out.push(`? has_stability > ${round2(stability(tag) - 0.01)}`);
      if (b.ws > a.ws + 0.001 || b.ws < a.ws - 0.001) out.push(`? has_war_support > ${round2(warSupport(tag) - 0.01)}`);
      for (const id in W.s) {
        const x = old.s[id] || baseStates.get(Number(id)), y = W.s[id], say = (q) => out.push(`? ${id} = { ${q} }`);
        if (!x || y.made) continue;
        if (x.owner !== y.owner) say(`is_owned_by = ${y.owner}`);
        for (const t of y.cores) if (!x.cores.includes(t)) say(`is_core_of = ${t}`);
        for (const k of new Set([...Object.keys(x.b), ...Object.keys(y.b)])) if (storeys(x, k) !== storeys(y, k)) say(storeys(y, k) > storeys(x, k) ? `${k} > ${storeys(y, k) - 1}` : `${k} < ${storeys(y, k) + 1}`);
        for (const k in y.fl) if (!(k in x.fl)) say(`has_state_flag = ${k}`);
        for (const k in y.dyn || NOTHING) if (!(k in (x.dyn || NOTHING))) say(`has_dynamic_modifier = { modifier = ${k} }`);
        if (x.cat !== y.cat) say(`has_state_category = ${y.cat}`);
      }
      return out;
    }

    /* ----- what the page shows of organizations, projects, the agency and the faction ----- */
    const STAT_NAMES = {
      soft_attack: T('Yumuşak saldırı'), hard_attack: T('Sert saldırı'), defense: T('Savunma'), breakthrough: T('Yarma'), ap_attack: T('Zırh delme'), armor_value: T('Zırh'), hardness: T('Sertlik'), maximum_speed: T('Hız'),
      reliability: T('Güvenilirlik'), build_cost_ic: T('Üretim bedeli'), fuel_consumption: T('Yakıt tüketimi'), supply_consumption: T('İkmal tüketimi'), air_attack: T('Hava saldırısı'), air_range: T('Menzil'), air_defence: T('Hava savunması'), air_agility: T('Çeviklik'), max_strength: T('Dayanıklılık'), max_organisation: T('Örgütlenme'),
      production_cost_factor: T('Üretim bedeli'), production_capacity_factor: T('Üretim hızı'), production_efficiency_gain_factor: T('Verim artışı'), production_efficiency_cap_factor: T('En yüksek verim'), production_resource_need_factor: T('Kaynak ihtiyacı'), production_resource_penalty_factor: T('Eksik kaynağın etkisi'), production_conversion_speed_factor: T('Dönüştürme hızı'),
      research_bonus: T('Araştırma bonusu'), task_capacity: T('Aynı anda iş'), size_up_requirement: T('Büyümek için gereken'), size_up_requirement_factor: T('Büyümek için gereken'), funds_gain: T('Fon kazancı'), funds_gain_factor: T('Fon kazancı'),
      design_team_assign_cost: T('Tasarımın günlük bedeli'), design_team_change_cost: T('Tasarım değiştirme bedeli'), industrial_manufacturer_assign_cost: T('Üretimin günlük bedeli'),
    };
    const statName = (k) => { const key = k.replace(ORG, ''); return STAT_NAMES[key] || plain(text(`STAT_COMMON_${k.toUpperCase()}`) || text(k)) || key.replace(/_/g, ' '); };
    const statLine = (k, n, of) => line(`${of ? `${of}: ` : ''}${statName(k)} ${/task_capacity$/.test(k) ? signed(n) : share(n)}`, tone(/cost|_need|consumption|requirement|penalty/.test(k) ? -n : n));
    const gearWord = (k) => plain(gear.has(k) ? gearName(k) : text(k) || text(`EQUIPMENT_${k}`) || k.replace(/_/g, ' '));
    const boonsAsLines = (list) => list.map(([kind, k, n]) => statLine(k, n, kind === 'same_as_mio' ? '' : gearWord(kind)));
    const partLines = (x) => [...(x.limit.length ? [line(T('Yalnızca: {0}', x.limit.map(gearWord).join(', ')))] : []), ...x.gear.map(([k, n]) => statLine(k, n)), ...x.make.map(([k, n]) => statLine(k, n, T('Üretim'))), ...x.own.map(([k, n]) => statLine(k, n, T('Kuruluş')))];
    const policyLines = (p) => [...p.own.map(([k, n]) => statLine(k, n, T('Kuruluş'))), ...boonsAsLines(p.gear), ...p.make.map(([kind, k, n]) => statLine(k, n, kind === 'same_as_mio' ? T('Üretim') : gearWord(kind))), ...describe(get(p.ast, 'on_add', []), self())];
    const yieldLines = (out, c) => [
      ...describe(get(out.ast, 'country_effects', []), c), ...out.gives.map(([, list]) => line(T('Açar: {0}', list.map(gearWord).join(', ')), 'good')), ...boonsAsLines(out.gear), ...boonsAsLines(out.units),
      ...((kids) => (kids.length ? [line(T('Tesisin eyaleti:'), '', kids)] : NONE))(describe(get(out.ast, 'facility_state_effects', []), c)), ...((kids) => (kids.length ? [line(T('Bilim insanı:'), '', kids)] : NONE))(describe(get(out.ast, 'scientist_effects', []), c)),
    ];
    // Where each trait stands in the tree: a trait may give its place from another one.
    function traitPlaces(d) {
      const at = new Map(), place = (id, depth) => { if (at.has(id)) return at.get(id); const x = d.traits.get(id); if (!x) return [0, 0]; const [a, b] = x.near && depth < 40 ? place(x.near, depth + 1) : [0, 0], p = [a + x.x, b + x.y]; at.set(id, p); return p; };
      for (const id of d.traits.keys()) place(id, 0);
      const left = Math.min(0, ...[...at.values()].map(p => p[0])), top = Math.min(0, ...[...at.values()].map(p => p[1])), taken2 = new Set();
      for (const p of at.values()) { p[0] -= left; p[1] -= top; while (taken2.has(`${p}`)) p[0]++; taken2.add(`${p}`); }
      return at;
    }
    const traitAst = (ast, key) => all(ast, 'trait').find(e => get(e.v, 'token') === key), localText = (t, key) => text(`${t}_${key}`) || text(key) || '';
    const tasksList = (id) => { const c = country(tag); return [...c.lab.flatMap((l, i) => (l.t && l.m === id ? [{ kind: 'lab', i, name: plain(text(l.t) || l.t) }] : NONE)), ...c.lines.flatMap((l, i) => (l.m === id ? [{ kind: 'line', i, name: gearName(l.e) }] : NONE))]; };
    const canServe = (id) => { const c = country(tag); return orgReady(tag, id) === false || tasksOf(id) >= orgStat(tag, id, 'task_capacity') ? [] : [...c.lab.flatMap((l, i) => (l.t && !l.m && orgFits(id, { tech: l.t }) ? [{ kind: 'lab', i, name: plain(text(l.t) || l.t) }] : NONE)), ...c.lines.flatMap((l, i) => (!l.m && orgFits(id, { gear: l.e }) ? [{ kind: 'line', i, name: gearName(l.e) }] : NONE))]; };
    function orgCard(id) {
      const d = orgOf(id), b = orgBox(tag, id), ready = orgReady(tag, id);
      return { id, name: plain(orgName(tag, id)), size: b.z, funds: b.f, need: orgNeed(tag, id), points: orgPoints(tag, id), ready, tasks: tasksOf(id), room: orgStat(tag, id, 'task_capacity'), kinds: d.kinds.map(gearWord), cats: d.cats.map(k => plain(text(`${k}_research`)) || k.replace(/_/g, ' ')), done: Object.keys(b.t).length, traits: d.traits.size };
    }
    const institutions = {
      hasInstitutions() { const { spy } = country(tag); return orgsOf(tag).length > 0 || projectsOf(tag).length > 0 || specs().length > 0 || upgradesKnown.size > 0 || Boolean(spy) || Object.keys(play.operations || NOTHING).length > 0 || aims.size + molds.size + pactRules.size > 0; },
      institutionTabs: () => ({ orgs: orgsOf(tag).length, projects: projectsOf(tag).length, agency: upgradesKnown.size + Object.keys(play.operations || NOTHING).length, pact: aims.size + molds.size + pactRules.size }),
      estimates: ESTIMATE,
      orgs: () => orgsOf(tag).filter(id => orgShown(tag, id) !== false).map(orgCard),
      orgView(id) {
        if ((play.orgs || NOTHING)[id] === undefined || !orgsOf(tag).includes(id)) return null;
        const d = orgOf(id), b = orgBox(tag, id), at = traitPlaces(d), c = orgScope(tag, id);
        return {
          ...orgCard(id), bonus: orgStat(tag, id, 'research_bonus'), designs: orgStat(tag, id, 'design_team_assign_cost'), makes: orgStat(tag, id, 'industrial_manufacturer_assign_cost'), wait: Math.max(0, b.cd - W.day), uses: tasksList(id), could: canServe(id), needs: judge(get(d.ast, 'available', []), c),
          first: d.first ? { name: plain(localOf(tag, d.first.key)), lines: partLines(d.first) } : null,
          traits: [...d.traits.values()].map(x => ({ id: x.id, name: plain(localOf(tag, x.key)), x: at.get(x.id)[0], y: at.get(x.id)[1], state: traitState(tag, id, x), gold: x.gold, from: [...new Set(x.need.flatMap(n => n[0]))].filter(k => d.traits.has(k)), xor: x.xor.filter(k => d.traits.has(k)) })).filter(x => x.state !== 'hidden'),
          policies: policiesOf(tag, id).filter(p => policyOf(p).shown(c) !== false).map((p) => { const x = policyOf(p); return { id: p, name: plain(localOf(tag, x.key)), cost: policyPrice(p), on: b.pol === p, ready: x.ready(c) !== false, lines: policyLines(x) }; }),
        };
      },
      orgTrait(id, key) { const d = orgOf(id), x = d.traits.get(key); return x ? { name: plain(localOf(tag, x.key)), state: traitState(tag, id, x), lines: [...partLines(x), ...describe(get((traitAst(d.ast, key) || NOTHING).v || [], 'on_complete', []), orgScope(tag, id))], needs: [...x.need.map(([list, n]) => ({ t: list.map(k => { const y = d.traits.get(k); return y ? plain(localOf(tag, y.key)) : k; }).join(n < list.length ? ` ${T('veya')} ` : ', '), ok: list.filter(k => k in orgBox(tag, id).t).length >= n })), ...judge(get((traitAst(d.ast, key) || NOTHING).v || [], 'available', []), orgScope(tag, id))] } : null; },
      growOrg: (id, key) => { const x = orgOf(id).traits.get(key); return Boolean(x) && traitState(tag, id, x) === 'open' && completeTrait(tag, id, key); },
      fundOrg: (id, n) => { fund(tag, id, n ?? Math.ceil(orgNeed(tag, id) - orgBox(tag, id).f)); return true; },
      givePolicy(id, pol) {
        const c = country(tag), b = orgBox(tag, id), p = pol && policyOf(pol), cost = p ? policyPrice(pol) : 0;
        if (p && (b.cd > W.day && !W.easy.free || c.pp < cost || !policiesOf(tag, id).includes(pol) || (p.ready(orgScope(tag, id)) === false && !W.easy.checks))) return false;
        c.pp -= cost;
        attach(tag, id, pol || '');
        return true;
      },
      engage,
      orgsFor: (kind, i) => { const c = country(tag), l = (kind === 'lab' ? c.lab : c.lines)[i]; return !l || (kind === 'lab' && !l.t) ? NONE : orgsOf(tag).filter(id => orgFits(id, kind === 'lab' ? { tech: l.t } : { gear: l.e }) && orgReady(tag, id) !== false && (l.m === id || tasksOf(id) < orgStat(tag, id, 'task_capacity'))).map(id => ({ id, name: plain(orgName(tag, id)) })); },
      // Bonuses of equipment that are in force, with where each comes from.
      gearBoons: () => boonsOf(tag).list.map(([kind, k, n, from]) => ({ ...statLine(k, n, gearWord(kind)), from: plain(from || '') })),
      projects() {
        const l = labOf(tag);
        return {
          fields: specs().map(spec => ({ id: spec, name: plain(text(spec) || spec.replace(/_/g, ' ')), points: l.pts[spec] || 0, part: l.up[spec] || 0, building: facilityFor(spec) ? buildingName(facilityFor(spec)) : '', key: facilityFor(spec), at: facilities(tag, spec).map(([id, n]) => ({ id, name: plain(stateName(id)), n })) })),
          list: projectsOf(tag).map((id) => { const d = projectOf(id), on = l.on.find(x => x.id === id); return { id, name: plain(projectName(tag, id)), spec: d.spec, state: projectState(tag, id), price: priceOfProject(tag, id).map(([k, n]) => ({ name: plain(text(k) || k.replace(/_/g, ' ')), n, have: l.pts[k] || 0 })), kept: id in l.kept,
            ...(on ? { at: plain(stateName(on.s)), who: thingName(thing('man', tag, on.m)), hurt: isHurt(tag, on.m), phase: on.k, share: on.k ? on.i / 100 : clamp(on.d / ESTIMATE.setUp, 0, 1), days: Math.ceil(((on.k ? 0 : ESTIMATE.setUp) + Math.ceil((100 - on.i) / d.step) * d.days - on.d) / projectSpeed(tag, on)) } : NOTHING) }; }).filter(p => p.state !== 'hidden'),
          people: scientistsOf(tag).map(id => ({ id, name: thingName(thing('man', tag, id)), hurt: isHurt(tag, id), busy: l.on.filter(x => x.m === id).map(x => plain(projectName(tag, x.id)))[0] || '', skills: specs().map(k => ({ name: plain(text(k) || k.replace(/_/g, ' ')), n: skillIn(tag, id, k) })), traits: [...traitsOf(tag, id)].map(x => text(x) || x) })),
          ask: l.ask.map((a, i) => { const p = prizeNow(a); return p ? { i, name: plain(localOf(tag, p.key)), project: plain(projectName(tag, a.p)), days: a.u - W.day, options: p.options.map(o => ({ id: o.id, name: plain(localOf(tag, o.key)) || T('Tamam'), usual: o.usual, lines: yieldLines(o.out, insideOf(thing('spp', tag, a.p), tag)) })) } : null; }).filter(Boolean),
          won: Object.keys(l.done).map(id => plain(projectName(tag, id))),
        };
      },
      projectView(id) {
        const d = projectOf(id), c = insideOf(thing('spp', tag, id), tag), l = labOf(tag);
        return { desc: plain(localText(tag, d.desc)), needs: [...d.needs.map(k => ({ t: plain(projectName(tag, k)), ok: k in l.done })), ...judge(get(d.ast, 'available', []), c)], lines: yieldLines(d.out, self()), days: d.days, step: d.step, steps: Math.ceil(100 / d.step),
          prizes: d.prizes.map(p => ({ name: plain(localOf(tag, p.key)), once: p.once, min: p.min, max: p.max, won: Boolean((l.won[id] || NOTHING)[p.id]), options: p.options.map(o => ({ name: plain(localOf(tag, o.key)), lines: yieldLines(o.out, c) })) })),
          places: facilities(tag, d.spec).filter(x => roomIn(tag, d.spec, x[0]) > 0).map(([s]) => ({ id: s, name: plain(stateName(s)) })), people: freeScientists(tag).map(m => ({ id: m, name: `${thingName(thing('man', tag, m))} (${skillIn(tag, m, d.spec)})` })) };
      },
      startProject: (id, at, man) => startProject(tag, id, at, man), stopProject: id => stopProject(tag, id), finishProject: (id) => { completeProject(tag, id, whereProject(id)); return true; }, whereProject,
      choosePrize: (i, option) => choosePrize(tag, i, option), breakThrough: (spec, n) => { const l = writeLab(tag); l.pts[spec] = Math.max(0, (l.pts[spec] || 0) + n); return true; }, newScientist: spec => newScientist(tag, spec ? { [spec]: 2 } : {}),
      agency() {
        const { spy } = country(tag), job = spy && spy.job;
        return {
          on: Boolean(spy && spy.d), name: (spy && spy.n) || '', job: job ? { id: job.id, name: job.id ? plain(localOf(tag, job.id)) : T('İstihbarat teşkilatı'), share: clamp(job.p / agencyTime(tag), 0, 1), days: agencyTime(tag) - job.p } : null,
          upgrades: [...upgradesKnown.values()].filter(u => u.shown(self()) !== false || upgradeLevel(tag, u.id)).map((u) => { const n = upgradeLevel(tag, u.id), next = u.levels[n]; return { id: u.id, branch: plain(text(u.branch) || u.branch.replace(/_/g, ' ')), name: plain(localOf(tag, u.id)), n, top: upgradeTop(u.id), ready: u.ready(self()) !== false || Boolean(W.easy.checks), needs: judge(get(u.ast, 'available', []), self()),
            now: u.levels.slice(0, n).flatMap(l => describeModifiers(l.mods.map(([k, v]) => ({ k, v })))), next: next ? [...describeModifiers(next.mods.map(([k, v]) => ({ k, v }))), ...describe(get(next.ast, 'complete_effect', []), self())] : [] }; }),
        };
      },
      // Agents, networks and operations: everything that the page shows of them.
      agents() {
        const spy = spyOf(tag), nameOf = (t) => (t ? countryName(t) : '');
        const targets = [...new Set([...country(tag).wars, ...Object.keys(spy.net || NOTHING), ...(ground ? bordersOf(tag).land : NONE), ...everyCountry()])].filter(t => t !== tag && exists(t) !== false).map(t => ({ tag: t, name: countryName(t), net: networkOf(tag, t) }));
        return {
          slots: agentSlots(tag), free: freeAgentSlots(tag), next: freeAgentSlots(tag) ? Math.max(1, ESTIMATE.recruit - (spy.rec || 0)) : 0, auto: Boolean(W.auto.org), crypto: canCrack(tag), missions: Object.keys(MISSIONS).map(id => ({ id, where: MISSIONS[id] })), targets,
          list: agentsOf(tag).map((id) => { const { op } = personOf(tag, id), job = jobOf(tag, id); return { id, name: personCalled(tag, id), traits: [...traitsOf(tag, id)].map(x => plain(text(x) || x.replace(/_/g, ' '))), m: op.m, at: op.at, atName: nameOf(op.at), hide: Math.max(0, (op.hide || 0) - W.day), cap: nameOf(op.cap), job: job ? operationName(tag, job.id) : '' }; }),
          nets: Object.entries(spy.net || NOTHING).map(([t, n]) => ({ tag: t, name: countryName(t), n })), key: spy.key || '',
          known: [...new Set([...Object.keys(spy.net || NOTHING), ...Object.keys(spy.int || NOTHING), ...Object.keys(spy.tok || NOTHING), ...Object.keys(spy.dec || NOTHING)])].map(t => ({ tag: t, name: countryName(t), intel: INTEL.map((k, i) => intelOn(tag, t, i)), dec: (spy.dec || NOTHING)[t] || 0, tokens: Object.keys((spy.tok || NOTHING)[t] || NOTHING).map(k => plain(text(tokenOf(k).name) || k)) })),
          plans: plansOf(tag).map(id => { const d = operationOf(id); return { id, name: operationName(tag, id), days: d.days, net: d.net, men: d.men, risk: d.risk }; }),
          jobs: (spy.ops || NONE).map((o, i) => { const d = operationOf(o.id); return { i, name: operationName(tag, o.id), at: countryName(o.to), on: Boolean(o.on), part: d.days > 0 ? clamp(o.p / d.days, 0, 1) : 1, days: Math.max(0, Math.ceil(d.days - o.p)), want: Object.entries(o.want).map(([k, n]) => ({ name: gearName(k), n })), phases: o.ph.map(p => plain(text(phaseOf(p).name) || p)) }; }),
        };
      },
      plan(id, to) {
        const d = operationOf(id), x = underCover(tag, to || ''), asked = (k) => (to ? judge(get(d.ast, k, []), x) : NONE);
        return { id, desc: plain(text(d.desc)), why: planHurdle(tag, id, to || ''), needs: [...asked('visible'), ...asked('available'), ...asked('requirements')], lines: describe(get(d.ast, 'outcome_execute', []), x), extra: describe(get(d.ast, 'outcome_extra_execute', []), x), chance: d.luck, gear: d.needs.gear.map(([k, n]) => ({ name: gearName(k), n: Math.ceil(n * planPrice(tag, d)) })),
          tokens: d.tokens.map(k => plain(text(tokenOf(k).name) || k)), wants: d.wants.map(k => plain(text(tokenOf(k).name) || k)), places: to ? placesOfPlan(d, to).map(s => ({ id: s, name: stateName(s) })) : NONE };
      },
      networkOf: (t) => networkOf(tag, t), orderAgent: (id, m, at) => orderAgent(tag, id, m, at), startPlan: (id, to, st) => startOperation(tag, id, to, Number(st) || 0), freePlan: (id, to, st) => startOperation(tag, id, to, Number(st) || 0, true),
      stopPlan(i) { const { ops } = writeSpy(tag); return ops.splice(i, 1).length > 0; }, newAgent: () => Boolean(newAgent(tag)), guestRoom: (t) => guestRoom(tag, t), sendGuests: (t, n) => sendGuests(tag, t, Math.min(n, ownDivisions(tag))), sendAttache: (t) => sendAttache(tag, t),
      breakCipher(t) { const spy = writeSpy(tag); if (t && ((spy.dec[t] || 0) >= 1 || !canCrack(tag))) return false; spy.key = t; return true; },
      agencyWork(id) {
        const c = country(tag), u = upgradesKnown.get(id);
        if ((c.spy && c.spy.job) || (id ? !u || !c.spy || !c.spy.d || upgradeLevel(tag, id) >= upgradeTop(id) || (u.ready(self()) === false && !W.easy.checks) : c.spy && c.spy.d)) return false;
        c.spy = { d: 0, n: '', up: {}, ...c.spy, job: { id: id || '', p: 0 } };
        touch(tag);
        return true;
      },
      agencyNow: (id) => { if (id) upgradeAgency(tag, id); else foundAgency(tag, ''); return true; }, agencyStop() { const { spy } = country(tag); if (!spy || !spy.job) return false; spy.job = null; if (!spy.d && !spy.net) delete country(tag).spy; touch(tag); return true; },
      pact() {
        const f = pactOf(tag), name = (id) => { const w = aims.get(id); return plain(localOf(f ? f.lead : tag, w ? w.key : id)); }, state = (id) => (f && (f.g || NOTHING)[id]);
        const goal = (id) => { const w = aims.get(id), s = state(id), c = self(f ? f.lead : tag); return { id, name: name(id), kind: w ? w.kind : '', desc: w ? plain(localText(tag, w.desc)) : '', on: Boolean(s), ok: Boolean(s && s.ok), part: f && (s || f.man === id) ? goalPart(f, id) : null, ready: !w || (w.shown(c) !== false && w.ready(c) !== false), needs: w ? judge(get(w.ast, 'completed', []), c) : [], lines: w ? describe(get(w.ast, 'complete_effect', []), c) : [] }; };
        return {
          name: f ? country(tag).fac : '', lead: f ? f.lead : '', leads: Boolean(f && f.lead === tag), members: f ? f.in.length : 0, manifest: f && f.man ? goal(f.man) : null, initiative: f ? f.ini || 0 : 0, power: f ? f.pow || 0 : 0, influence: f ? (f.inf || NOTHING)[tag] || 0 : 0,
          goals: [...new Set([...Object.keys((f && f.g) || NOTHING), ...aims.keys()])].filter(id => !f || f.man !== id).map(goal), molds: [...molds.values()].map(m => ({ id: m.id, name: plain(localOf(tag, m.key)) })),
          rules: [...pactRules.values()].reduce((map, r) => { const g = groupOfRule(r.id); (map.get(g) || map.set(g, []).get(g)).push({ id: r.id, name: plain(localOf(tag, r.key)), on: Boolean(f && (f.r || NOTHING)[g] === r.id), lines: describeModifiers(r.mods.map(([k, v]) => ({ k, v }))) }); return map; }, new Map()),
          ruleName: g => plain(text(g) || g.replace(/_/g, ' ')),
        };
      },
      fromMold: (id) => { fromMold(tag, id); return true; }, aim: (id) => { const f = pactOf(tag); if (!f || (f.g || NOTHING)[id]) return false; aim(f, id); return true; }, unaim: (id) => { const f = pactOf(tag); if (!f) return false; dropWish(f, id); return true; }, fulfil: (id) => { const f = pactOf(tag); if (!f) return false; fulfil(f, id); return true; },
      setPactRule: (id) => { const f = pactOf(tag); if (!f) return false; setRule(f, id); return true; }, setManifest: (id) => { const f = pactOf(tag); if (!f) return false; f.man = id; return true; },
    };
    // The computer looks after them: the best trait, whoever fits a task, every project that can start, the next upgrade.
    function tend() {
      const c = country(tag), best = (list, worth) => list.reduce((a, b) => (a === null || worth(b) > worth(a) ? b : a), null);
      for (const id of orgsOf(tag)) {
        for (let n = orgPoints(tag, id); n > 0; n--) { const x = best([...orgOf(id).traits.values()].filter(y => traitState(tag, id, y) === 'open'), y => y.ai(orgScope(tag, id)) || 0); if (!x) break; completeTrait(tag, id, x.id); }
        if (c.pp > 60) for (const job of canServe(id)) if (tasksOf(id) < orgStat(tag, id, 'task_capacity')) engage(job.kind, job.i, id);
      }
      for (const id of projectsOf(tag)) if (projectState(tag, id) === 'open') startProject(tag, id);
      if (upgradesKnown.size && spareFactories(tag) >= ESTIMATE.agencyWorks + PER_PROJECT) { const next = [...upgradesKnown.values()].find(u => upgradeLevel(tag, u.id) < upgradeTop(u.id) && u.shown(self()) !== false && u.ready(self()) !== false); institutions.agencyWork(c.spy && c.spy.d ? (next || NOTHING).id || '' : ''); }
    }

    const api = {
      ...institutions, look, changes, expect, strangeNames, skipped: passed, parts: withinReach, touched, grade, ledger,
      // The sums behind the numbers of a country: where stability and war support come from, and any modifier.
      sums: (t = tag) => ({ stability: stability(t), warSupport: warSupport(t), stabilityParts: stabilityParts(t), supportParts: supportParts(t), mods: { ...modifiersOf(t) }, factories: { ...factoriesOf(t) } }), mightOf, met, everyDeed, tag, get focuses() { return grove().focuses; }, get byId() { return grove().byId; }, treeId: () => W.tree || '', decisions, hasDecision: (id) => Boolean(decisionOf(id)), aimedAt: (id) => { const d = seekers.get(id); return d ? (firstTarget(d) || NOTHING).id || '' : id; }, choicesOf: (id) => eventOf(id).options.length, log, unknown, missing, problems, ideologies, statesKnown,
      get world() { return W; },
      reset, save, load, day, status, statuses, begin, abandon, canAbandon, chooseFocus, carryOn,
      // The focuses that go on and on, as the page shows them; null: the mod has none for this country.
      steadyView() {
        const list = paletteOf(tag);
        return list.length ? { now: W.steady || '', done: Object.keys(country(tag).done).length, need: STEADY_AFTER, list: list.map(x => ({ id: x.id, name: plain(text(x.id) || x.id.replace(/_/g, ' ')), desc: text(`${x.id}_desc`) || '', icon: x.icon, cost: Number(valueOf(x.cost, self())) || 0, stop: W.steady === x.id ? '' : steadyStop(x, tag), needs: judge(x.needs), lines: describeModifiers(get(x.ast, 'modifier', [])) })) } : null;
      },
      // What a focus says about itself besides its conditions.
      focusFacts(id) {
        const f = grove().byId.get(id), war = f ? all(f.extra, 'will_lead_to_war_with').map(e => countryName(String(e.v))) : [], tip = f && find(f.extra, 'complete_tooltip');
        return !f ? null : { tip: tip ? describe(tip.v, self()) : [], notes: [f.stays && T('Başlayınca bırakılamaz'), f.exiled && T('Teslim olduktan sonra da alınabilir'), f.anyway && T('Koşulu sağlanmasa da atlanabilir'), f.jointly && T('Ortak odak: katılan bütün ülkeler için biter'), war.length && T('Savaşa yol açar: {0}', war.join(', '))].filter(Boolean) };
      },
      takeStops() { const s = stops; stops = []; return s; },
      // Follows what the scripts do for one country; `hooks`: also what runs each day, week and month. null: no longer.
      follow(who, o = {}) {
        if (who === null) { trail = null; watches.clear(); halts = []; listReaders(); return; }
        if (trail === null || trail.who !== who) { trail = { who, hooks: false, list: [], no: trail === null ? 0 : trail.no }; halts = halts.map(h => haltAt(h.v)); listReaders(); for (const w of readers) w.by = []; for (const w of watches.values()) w.seen = [[W.day, valueNow(w), trail.no]]; if (W) settleHalts(); }
        if (o.hooks !== undefined) trail.hooks = Boolean(o.hooks);
      },
      get trail() { return trail === null ? { list: NONE, no: 0, hooks: false, who: '' } : trail; },
      // Everything that was written down so far, for `unfollow`, also of a game that is made anew from changed files.
      followed: () => (trail === null ? null : { who: trail.who, no: trail.no, list: trail.list.slice(), watches: Object.fromEntries([...watches].map(([name, w]) => [name, [w.seen.slice(), w.by.slice()]])), causes: [...causeBook] }),
      // Back to where `no` was the last number; `all`: what `followed` gave before the player began to look back.
      unfollow(no, all = null) {
        if (trail === null) return;
        const known = all !== null && all.who === trail.who, until = (list) => list.filter(x => x.no <= no);
        trail.list = until(known ? all.list : trail.list);
        for (const [name, w] of watches) { const [seen, by] = (known && all.watches[name]) || [w.seen, w.by]; w.seen = seen.filter(x => x[2] <= no && x[0] <= W.day); w.by = by.filter(x => x.n <= no); }
        for (const h of halts) h.by = h.by.filter(x => x.n <= no);
        if (all !== null) for (const [name, list] of all.causes) if (!causeBook.has(name)) causeBook.set(name, list);
        trail.no = no;
        // A value also moves without a script, and some are watched only since a later day: what it is now ends the list.
        for (const w of watches.values()) { const now = valueNow(w), last = w.seen[w.seen.length - 1]; if (!last || !Object.is(last[1], now)) w.seen.push([W.day, now, no]); }
      },
      scopeTitle(s) { const n = typeof s === 'string' && /^\d+$/.test(s) ? Number(s) : s; return typeof n === 'number' && !stateOf(n) ? String(n) : plain(scopeName(n)); },
      decisionTitle(id) { const d = decisions.get(id) || [...decisions.values()].find(x => x.key === id); return d ? plain(decisionName(d)) : id; },
      // What called the event that waits for an answer.
      get calledBy() { return (trail !== null && W.ask.length && causeFor(W.ask[0])) || null; },
      watch(names) {
        for (const name of watches.keys()) if (!names.includes(name)) watches.delete(name);
        for (const name of names) if (!watches.has(name)) { const w = { read: null, seen: [], by: [] }; try { w.read = readerOf(name); } catch (_) { w.read = () => null; } watches.set(name, w); w.seen.push([W.day, valueNow(w), trail === null ? 0 : trail.no]); }
        listReaders();
      },
      watchList() { return [...watches].map(([name, w]) => ({ name, now: valueNow(w), when: Boolean(asked(name)), seen: w.seen, by: w.by })); },
      halt(list) { halts = list.map(haltAt); listReaders(); return api.haltList(); },
      haltList: () => halts.map(h => ({ v: h.v, k: h.k, now: h.read ? valueNow(h) : null })),
      complete(id) { finish(grove().byId.get(id), 'done'); },
      answer(i) { if (W.ask.length && i < eventOf(W.ask[0].id).options.length) { choose(W.ask.shift(), i); sought.clear(); } },
      get pending() { return W.ask.length ? eventView(W.ask[0]) : null; },
      fireEvent(id) { fire({ id, to: tag, from: tag }); return events.has(id); },
      meddle,
      // What can be done to a country from outside.
      meddling(t) {
        const c = country(t);
        return {
          rules: ideologies.filter(g => g !== c.gov).map(g => [g, ideologyName(g)]), wars: c.wars.length, fac: c.fac, parts: ownedBy(t).length,
          foes: Object.keys(W.c).filter(x => x !== t && !country(x).gone && ownedBy(x).length && !atWar(t, x)).map(x => [x, countryName(x)]).sort((a, b) => a[1].localeCompare(b[1])),
          blocs: Object.keys(W.fac).filter(n => n !== c.fac && W.fac[n].in.length && !W.fac[n].in.some(x => atWar(x, t))).map(n => [n, plain(n)]),
        };
      },
      run(script, scope = tag) { const c = new Ctx(scope, tag, tag, null); record('line', script.slice(0, 200), trail === null ? tag : trail.who, () => effects(parse(script))(c)); sought.clear(); freshen(); },
      test(script, scope = tag) { return conditions(parse(script))(new Ctx(scope, tag, tag, null)); },
      why(script, scope = tag) { return judge(parse(script), new Ctx(scope, tag, tag, null)); },
      assume(id, value) { if (value === null) delete W.as[id]; else W.as[id] = value; unknown.delete(id); usables.clear(); sought.clear(); allowedJobs.clear(); findHidden(); },
      get assumptions() { return W.as; },
      explainAssumption(id) { const bar = id.indexOf('|'), s = id.slice(0, bar), scope = /^\d+$/.test(s) ? Number(s) : s; return { scope: scopeName(scope), t: explain(parse(id.slice(bar + 1))[0] || { k: '', v: '' }, new Ctx(scope, tag, tag, null)) }; },
      view() {
        const c = country(tag), pp = politicalPower(tag);
        return {
          day: W.day, date: dateOf(W.day), pp: c.pp, power: pp, stability: stability(tag), warSupport: warSupport(tag), manpower: manpower(tag), xp: c.xp, command: c.cp, slots: c.slots,
          factories: factoriesOf(tag), gov: c.gov, pop: c.pop, leader: leaderOf(tag), name: countryName(tag), wars: c.wars, faction: c.fac, lord: c.lord, threat: W.threat,
          idle: { civ: W.auto.build || W.ai ? 0 : Math.max(0, spareFactories(tag) - c.que.length * PER_PROJECT), lab: techs.size && !W.auto.tech && !W.ai ? c.slots - c.lab.reduce((n, l) => n + (l.t ? 1 : 0), 0) : 0 },
          ideas: Object.keys(c.ideas).map(id => { const i = ideaOf(id); return { id, until: c.ideas[id], job: Boolean(i && i.job), cat: i ? i.cat : '', picture: i ? get(i.ast, 'picture', id) : id }; }).filter(x => !/^hidden/.test(x.cat)),
          focus: W.focus, flags: c.fl, globals: W.gf, variables: Object.fromEntries(Object.entries({ ...c.v, ...Object.fromEntries(Object.entries(W.gv).map(([k, x]) => [`global.${k}`, x])) }).map(([k, x]) => (isList(x) ? [k.slice(0, -1), `[${x.join(', ')}]`] : [k, x]))), states: ownedBy(tag).length,
        };
      },
      // Who plays: the country of the game first. Another one can be taken over by a person, or given back to the computer.
      players: () => [tag, ...(W.men || NONE)], byHand,
      setPlayer(t, on = true) {
        if (t === tag || !nations.has(t) && !exists(t)) return false;
        const rest = (W.men || []).filter(x => x !== t);
        W.men = on ? [...rest, t] : rest;
        if (!W.men.length) delete W.men;
        if (!on) W.ask = W.ask.filter((job) => { if (job.to !== t) return true; choose(job, -1); return false; });
        moves++;
        return true;
      },
      decisionList(t = tag) {
        const out = [], m = mindOf(t);
        for (const d of usableDecisions(t)) {
          const s = decisionState(d, t);
          if (s === 'hidden' || s === 'waiting') continue;
          const c = at(d, t);
          out.push({ id: d.id, state: s, cat: d.cat, name: decisionName(d, t), desc: fill(loc[`${d.key}_desc`] || '', c), cost: d.pays ? null : valueOf(d.cost, c) || 0, costText: d.costText ? text(d.costText, c) : '', icon: d.icon, until: m.dec[d.id] ?? m.mis[d.id], good: d.good, mission: isMission(d), lasts: d.lasts === null ? null : valueOf(d.lasts, c) });
        }
        return out;
      },
      decisionDetails(id, t = tag) { const d = decisionOf(id), c = at(d, t); return { needs: judge(get(d.ast, 'available', []), c), effects: describe(get(d.ast, 'complete_effect', []), c), after: describe(get(d.ast, 'remove_effect', []), c), fail: describe(get(d.ast, 'timeout_effect', []), c), modifiers: all(d.ast, 'modifier').flatMap(e => describeModifiers(e.v)) }; },
      // The government: every group of places with who holds them. `offers` lists who could take one.
      government() {
        const c = country(tag), groups = new Map();
        for (const s of seats.values()) {
          if (s.hidden) continue;
          const held = heldIn(c, s.id).map(id => jobView(ideaOf(id)));
          if (!held.length && !candidates(s.id).length) continue;
          (groups.get(s.group) || groups.set(s.group, []).get(s.group)).push({ id: s.id, name: seatName(s.id), n: Math.max(s.n, held.length), held });
        }
        return [...groups].map(([id, list]) => ({ id, name: seatName(id), seats: list }));
      },
      offers(cat) {
        const order = { held: 0, open: 1, unsure: 1, poor: 2, blocked: 3 };
        return candidates(cat).map(jobView).filter(i => i.state !== 'hidden').sort((a, b) => (order[a.state] - order[b.state]) || a.cost - b.cost);
      },
      jobNeeds: (id) => { const i = ideaOf(id); return i && i.job ? about(i, x => judge(get(i.ast, 'available', []), x), self()) : []; },
      appoint, dismiss,
      economy() {
        const c = country(tag), f = factoriesOf(tag), goods = consumerGoods(tag), spare = spareFactories(tag), exported = clamp(mod(tag, 'min_export'), 0, 1);
        let left = spare;
        const all = resourcesOf(tag);
        return {
          ...f, goods, spare, busy: Math.min(spare, c.que.length * PER_PROJECT), auto: Boolean(W.auto.build), exported,
          queue: c.que.map((q, i) => {
            const n = Math.min(left, PER_PROJECT), cost = buildCost(q.b, q.s, q), rate = n * buildSpeed(q.b, q.s);
            left -= n;
            return { i, b: q.b, name: q.was ? `${buildingName(q.was)} → ${buildingName(q.b)}` : buildingName(q.b), state: stateName(q.s), at: q.at || '', n: q.n, share: clamp(q.p / cost, 0, 1), factories: n, days: rate ? Math.ceil((cost - q.p) / rate) : null };
          }),
          trade: imports(c),
          resources: resourceList(all),
          speed: 1 + mod(tag, 'production_speed_buildings_factor'),
        };
      },
      buildings: () => [...yards].map(([id, y]) => ({ id, name: buildingName(id), cost: y.cost })),
      sites: (b) => [tag, ...everyCountry().filter(t => t !== tag && buildsFor(tag, t))].flatMap(ownedBy).map(id => ({ id, name: stateName(id), room: room(b, id), level: stateOf(id).b[b] || 0, days: buildDays(b, id) })).filter(s => s.room > 0).sort((a, b2) => a.days - b2.days || b2.room - a.room),
      order, convert, setLevel, unorder(i) { country(tag).que.splice(i, 1); }, hurry(i) { const { que } = country(tag); if (que[i]) que.unshift(...que.splice(i, 1)); },
      setAuto(what, on) { W.auto[what] = on; country(tag).planned = ''; if (!on) return; if (what === 'arms' && gear.size) planMaking(); if (what === 'army' && armyKnown) planArmy(); if (what === 'build') planBuilding(); if (what === 'tech' && techs.size) planResearch(); if (what === 'gov') govern(); if (what === 'doctrine' && docs.size) { planDrill(country(tag)); planDoctrines(tag); } },
      hasGear: gear.size > 0, hasArmy: armyKnown, get perTrade() { return perTrade(); }, trade,
      production() {
        const c = country(tag), f = factoriesOf(tag), work = lineWork(c);
        return {
          mil: f.mil, nav: f.nav, busy: { mil: Math.min(f.mil, busyLines('mil')), nav: Math.min(f.nav, busyLines('nav')) }, top: topEfficiency(), auto: Boolean(W.auto.arms),
          lines: c.lines.map((l, i) => { const w = work[i]; return { i, id: l.e, name: gearName(l.e), kind: w.g.kind, want: l.n, n: w.n, efficiency: w.g.kind === 'nav' ? null : l.f, share: clamp(l.p / w.cost, 0, 1), weekly: w.ic * 7 / w.cost, days: w.ic ? (w.cost - l.p) / w.ic : null, cost: w.cost, org: l.m || '', orgName: l.m ? plain(orgName(tag, l.m)) : '', lack: Object.entries(w.lack).map(([r, n]) => ({ name: resourceName(r), n })), penalty: w.penalty, res: priceOf(w.g) }; }),
          resources: resourceList(),
          stock: Object.keys(c.stock).map(id => ({ id, name: gearName(id), n: c.stock[id], kind: (gearOf(id) || {}).kind || 'mil' })).sort((a, b) => b.n - a.n),
        };
      },
      gearOffers: () => { const made = new Set(country(tag).lines.map(l => l.e)); return makeable().filter(g => !made.has(g.id)).map(g => ({ id: g.id, name: gearName(g.id), of: gearName(g.of), kind: g.kind, year: g.year, cost: g.cost, res: priceOf(g) })).sort((a, b) => a.kind.localeCompare(b.kind) || a.of.localeCompare(b.of) || b.year - a.year); },
      makeLine(id) { const g = gearOf(id); return Boolean(g) && makeLine(id, clamp(factoriesOf(tag)[g.kind] - busyLines(g.kind), 0, 5)); },
      sizeLine(i, step) { const l = country(tag).lines[i]; if (!l) return false; const { kind } = gearOf(l.e); return step > 0 && busyLines(kind) >= factoriesOf(tag)[kind] ? false : sizeLine(i, l.n + step); },
      dropLine(i) { country(tag).lines.splice(i, 1); worked = null; },
      army() {
        const c = country(tag), free = manpower(tag);
        return {
          divisions: divisions(c), manpower: free, auto: Boolean(W.auto.army), names: Object.fromEntries(Object.keys(c.tpl).map(k => [k, c.div[k] || 0])), others: Object.entries(c.div).filter(([k]) => !c.tpl[k]).map(([name, n]) => ({ name, n })),
          templates: Object.keys(c.tpl).filter(k => !c.tpl[k].by).map((name) => {
            const need = needOf(name), t = c.tpl[name], say = (list) => Object.entries(list).map(([id, n]) => `${n} ${plain(text(id)) || id.replace(/_/g, ' ')}`).join(', ');
            return { name, n: c.div[name] || 0, made: [say(t.r), say(t.s)].filter(Boolean).join(' + '), mp: need.mp, days: trainingDays(need), can: need.mp ? Math.floor(free / need.mp) : 99, ...(need.elite ? { elite: need.elite, room: Math.floor(eliteRoom(c).left / need.elite) } : {}), needs: Object.entries(need.gear).map(([k, n]) => ({ name: gearName(k), n, have: inStock(c, k) })) };
          }),
          elite: eliteRoom(c),
          training: c.trn.map((t, i) => {
            const need = needOf(t.t), days = trainingDays(need);
            let have = 0, all = 0;
            for (const k in need.gear) { all += need.gear[k] * t.n; for (const id in t.got) if (isKind(id, k)) have += t.got[id]; }
            return { i, name: t.t, n: t.n, days: Math.max(0, days - t.d), share: clamp(t.d / days, 0, 1), armed: all ? clamp(have / all, 0, 1) : 1 };
          }),
        };
      },
      train, untrain, terrainName,
      // Planes, ships, fuel, commanders and doctrines
      airView, seaView, fuelView, whose, placeName, takeOver, wish, wishRaid, leaveTo, commandersView, doctrinesView, assign, promote, hireCommander,
      get hasDoctrines() { return docs.size > 0; }, adoptDoctrine: (id) => adopt(tag, id), setDrill(k, on) { country(tag).drill[k] = on ? 1 : 0; },
      doctrineLines: (id) => describeModifiers(parse((docs.get(id) || NOTHING).mods || '')),
      // War: the ground from the map, who stands where, orders, the peace table and the other countries.
      setGround, warKnown, get hasGround() { return Boolean(ground); }, armiesOnMap, warView, groundView, sendTroops, attackState, haltAttack, releaseTroops: release, armySize: (id) => { const a = country(tag).arm[id]; return a ? sizeOf(a) : 0; }, frontStates: () => sideOf(tag).front.flatMap(f => (country(tag).arm[f.id] || holder(f.id) === tag ? [f.id] : NONE)), holderOf: holder, seaTo, muster,
      setEasy(key, on) { if (on) W.easy[key] = 1; else delete W.easy[key]; if (key === 'free' && on) plenty(country(tag)); if (key === 'checks') { usables.clear(); sought.clear(); findHidden(); } },
      setCalm(on) { W.calm = on ? 1 : 0; W.live = on ? 0 : 1; W.woke = country(tag).wars.length ? 1 : 0; usables.clear(); sought.clear(); findHidden(); },
      hasState: (id) => baseStates.has(Number(id)),
      dynamicNames: () => Object.keys(play.dynamic || {}).map(id => [id, plain(text(id) || id)]),
      finishAt(id) { const { owner } = stateOf(id); if (country(owner)) finishWorks(country(owner), owner, id); },
      repair(id, key = '') { const s = writeState(id); if (!s || !s.dm) return; for (const k of Object.keys(s.dm)) if (!key || k === key || k.startsWith(`${key}@`)) { mend(s, k, 0); if ((yards.get(k.split('@')[0]) || NOTHING).prov) tallyUp(s, k.split('@')[0]); } works++; },
      setHand(on) { W.hand = on ? 1 : 0; if (!on && country(tag).wars.length) assignCommanders(); if (!on) for (const id in country(tag).arm) release(id); }, setStance(foe, what) { country(tag).post[foe] = what; }, setLive(on) { W.live = on ? 1 : 0; usables.clear(); sought.clear(); allowedJobs.clear(); }, setHistory(on) { W.hist = Boolean(on); if (on) Object.assign(W, { past: deedsBefore(W.day), late: [] }); }, get hasHistory() { return readDeeds().length > 0; },
      aims: plansFor, peaceView, peaceCost, makePeace(terms) { if (W.deal) settle(W.deal, terms); }, dealings, deal, sendMotion, motionOf, motionName: id => plain((motions.get(id) || { name: id }).name), justifying: () => W.just[tag] || null,
      get letter() { const m = W.mail[0]; return m ? { ...m, name: countryName(m.from), faction: country(m.from).fac } : null; }, reply,
      countryView(t) {
        const c = country(t), like = (c.op[tag] || { n: 0 }).n;
        return { tag: t, name: countryName(t), gov: c.gov, ideology: c.gov ? ideologyName(c.gov) : '', faction: c.fac, lead: c.fac && W.fac[c.fac] ? W.fac[c.fac].lead === t : false, lord: c.lord ? countryName(c.lord) : '', relation: relationTo(t), wars: c.wars.map(countryName), out: Boolean(c.out), factories: factoriesOf(t), divisions: warKnown ? divisionsOf(t) : null, states: ownedBy(t).length, held: heldBy(t).length, stability: stability(t), warSupport: warSupport(t), opinion: like, power: warKnown ? powerOf(t) / Math.max(0.1, powerOf(tag)) : null, just: W.just[t] ? countryName(W.just[t].on) : '', guards: living().filter(x => country(x).v[`guarantee@${t}`]).map(countryName) };
      },
      countries: () => living().map(t => ({ tag: t, name: countryName(t), relation: relationTo(t), n: factoriesOf(t).all, near: bordersOf(tag).land.includes(t), war: country(t).wars.length > 0 })),
      // For who watches: the trees of all, the world in figures, and one country in full.
      watched, full, treeOf: groveOf, focusOf: (t) => mindOf(t).focus, sideOf: blocOf, headOf: (bloc) => (W.fac[bloc] ? W.fac[bloc].lead : bloc), isGreat, statusIn: (f, t) => status(f, self(t)),
      worldView() {
        const countries = living().map((t) => {
          const c = country(t), f = factoriesOf(t);
          return { tag: t, name: countryName(t), gov: c.gov, bloc: blocOf(t), lord: c.lord, civ: f.civ, mil: f.mil, nav: f.nav, all: f.all, divisions: warKnown ? divisionsOf(t) : 0, dead: Math.round(c.dead || 0), wars: c.wars.length, out: Boolean(c.out), great: isGreat(t) };
        });
        return { threat: W.threat, dead: allDead(), divisions: countries.reduce((n, c) => n + c.divisions, 0), countries, wars: warsNow(), battles: Object.keys(W.bat).length };
      },
      nationView(t) {
        if (!peek(t)) return null;
        const c = country(t), m = mindOf(t), g = groveOf(t), f = m.focus && g.byId.get(m.focus.id), lead = leaderOf(t), named = (id) => ({ id, name: plain(ideaName(id)) });
        const jobs = [...seats.values()].filter(s => !s.hidden).flatMap(s => holders(c, s.id).map(id => ({ ...named(id), seat: seatName(s.id), law: ideaOf(id).law, lines: describeModifiers(get(ideaOf(id).ast, 'modifier', [])) })));
        return {
          ...api.countryView(t), pp: c.pp, manpower: manpower(t), dead: Math.round(c.dead || 0), leader: lead ? plain(lead.name || '') : '', pop: c.pop, focus: f ? { id: f.id, title: plain(f.title), p: m.focus.p, need: m.focus.need } : null,
          done: Object.keys(c.done).filter(id => g.byId.has(id)).map(id => ({ id, title: plain(g.byId.get(id).title), day: c.done[id], skipped: Boolean(m.byp[id]) })).sort((a, b) => b.day - a.day), size: g.focuses.length,
          jobs, spirits: Object.keys(c.ideas).filter(id => { const i = ideaOf(id); return i && !i.job && !/^hidden/.test(i.cat); }).map(id => ({ ...named(id), lines: describeModifiers(get(ideaOf(id).ast, 'modifier', [])) })),
          foreign: (() => { const list = heldBy(t).map(stateOf).filter(s => taken(s) && !s.cores.includes(t)); return { n: list.length, cmp: list.reduce((n, s) => n + (s.cmp || 0), 0) / (list.length || 1), rst: list.reduce((n, s) => n + (s.rst || 0), 0) / (list.length || 1) }; })(),
          building: c.que.map(q => ({ name: buildingName(q.b), state: plain(stateName(q.s)), n: q.n })), decisions: Object.keys(m.dec).filter(id => decisionOf(id)).map(id => plain(decisionName(decisionOf(id), t))), exists: exists(t) !== false && !c.gone, at: warKnown ? chief(t) : 0,
        };
      },
      // The map: who owns a state, and a number that grows when one changes hands.
      get moves() { return moves; }, get pacts() { return pacts; },
      ownerOf: (id) => (stateOf(id) || {}).owner || '', stateOf, nameOfState: stateName, buildingName: (b) => plain(buildingName(b)),
      stateView(id) {
        const s = stateOf(id);
        if (!s) return null;
        const own = s.owner === tag && !s.con, works = own || (!s.con && buildsFor(tag, s.owner)), used = usedSlots(s);
        return {
          rule: taken(s) && !s.cores.includes(holder(id)) ? { cmp: s.cmp || 0, rst: s.rst || 0, restless: (s.rst || 0) >= RESTLESS } : null,
          id, name: stateName(id), owner: s.owner, ownerName: s.owner ? countryName(s.owner) : '', mine: own, cores: s.cores.map(t => ({ tag: t, name: countryName(t) })), manpower: headsIn(s), category: kindName(s.cat), slots: works ? slotsOf(s) : s.slots, used, builds: works,
          buildings: Object.entries(s.b).filter(([, n]) => n).map(([b, n]) => ({ id: b, name: buildingName(b), n })), resources: Object.entries(s.r || {}).filter(([, n]) => n).map(([r, n]) => ({ id: r, name: resourceName(r), n })),
          sites: works ? [...yards.keys()].map(b => ({ b, name: buildingName(b), room: room(b, id), days: buildDays(b, id) })).filter(x => x.room > 0) : [],
          queue: works ? country(tag).que.filter(q => q.s === id).map(q => ({ name: buildingName(q.b), n: q.n })) : [], focuses: grove().focuses.filter(f => statesOf(f).includes(id)).map(f => ({ id: f.id, title: f.title, status: status(f) })),
        };
      },
      // One state with everything that can be tried on it, and where each number comes from.
      stateLab(id) {
        const s = stateOf(id);
        if (!s || s.made) return null;
        const t = s.owner || tag, m = stateMods(s), holds = holder(id), { que } = country(t), all = provincesOf(s), shown = (list) => describeModifiers(list.map(([k, n]) => ({ k, v: String(round2(n * 100) / 100) }))).map((x, i) => ({ ...x, key: list[i] && list[i][0] }));
        const factor = mod(t, 'global_building_slots_factor'), nation = mod(t, 'global_building_slots'), total = slotsOf(s), used = usedSlots(s), kind = slotsOfKind(s.cat);
        const parts = [{ name: T('Kategori: {0}', kindName(s.cat)), n: kind }];
        if (s.slots !== kind) parts.push({ name: T('Betiklerin eklediği'), n: s.slots - kind });
        if (m.local_building_slots) parts.push({ name: T('Eyalet değiştiricileri'), n: m.local_building_slots });
        if (s.bf !== undefined && s.bf !== 1) parts.push({ name: 'buildings_max_level_factor', by: s.bf });
        for (const x of partsOf(t, 'global_building_slots_factor')) parts.push({ name: x.name, f: x.n });
        if (m.local_building_slots_factor) parts.push({ name: T('Eyalet değiştiricileri'), f: m.local_building_slots_factor });
        if (nation) for (const x of partsOf(t, 'global_building_slots')) parts.push({ name: x.name, n: x.n, late: true });
        const buildings = [...yards].map(([b, y]) => {
          const at = y.prov ? all.filter(p => !y.coast || byTheSea(s, p) || inProvince(s, b, p)).map(p => ({ p, n: inProvince(s, b, p), hurt: harm(s, `${b}@${p}`) })) : NONE;
          return { b, name: buildingName(b), shared: Boolean(y.shared), prov: Boolean(y.prov), n: storeys(s, b), hurt: y.prov ? at.reduce((n, x) => n + x.hurt, 0) : harm(s, b), max: Math.min(y.max || 99, 99), tech: allowedBy(t, y), queued: queued(id, b, false, t), why: hindrance(b, id, t), cost: buildCost(b, id, NOTHING, t), days: t === tag ? buildDays(b, id) : null, turns: turnsInto(b), at };
        }).filter(x => x.n || x.queued || !(yards.get(x.b).coast && ground && !coastal(id)));
        // The places one by one, as they are filled: what stands there, what is being built, what is free, and up to the limit of the game.
        const cells = [];
        for (const x of buildings) if (x.shared) { const turn = turning(id, x.b, t); for (let i = 0; i < x.n; i++) cells.push({ b: x.b, k: i >= x.n - Math.ceil(x.hurt - 1e-9) ? 'hurt' : i < turn ? 'turn' : 'full' }); }
        for (const q of que) if (q.s === id && !q.was && (yards.get(q.b) || NOTHING).shared) for (let i = 0; i < q.n; i++) cells.push({ b: q.b, k: 'busy', share: i ? 0 : clamp(q.p / buildCost(q.b, id, q, t), 0, 1) });
        const over = cells.length - total;
        for (let i = cells.length; i < total; i++) cells.push({ k: 'free' });
        for (let i = Math.max(total, cells.length); i < MOST_SLOTS; i++) cells.push({ k: 'shut' });
        const KINDS = { cat: T('Kategori'), dyn: T('Dinamik değiştirici'), script: T('Betik'), built: T('Bina'), law: T('İşgal yasası') };
        const mods = influences(s).map(x => ({ kind: x.kind, from: KINDS[x.kind], id: x.id, name: x.kind === 'cat' ? kindName(x.id) : x.kind === 'built' ? `${buildingName(x.id)} ×${x.n}` : plain(text(x.id) || x.id) || T('Betik'), until: x.until || 0, lines: shown(x.numbers).map(l => ({ ...l, idle: !LIVED.test(l.key || '') })) }));
        const asleep = Object.keys(s.dyn || NOTHING).filter(x => !mods.some(y => y.kind === 'dyn' && y.id === x));
        const people = mod(t, 'conscription') * (1 + mod(t, 'conscription_factor')), share = willing(s, t);
        return {
          ...api.stateView(id), key: s.name, con: s.con || '', conName: s.con ? countryName(s.con) : '', claims: (s.clm || NONE).map(x => ({ tag: x, name: countryName(x) })), cat: s.cat, shut: Boolean(s.no), coast: Boolean(ground && coastal(id)), dmz: Boolean(s.dmz),
          kinds: (kindsOfState.size ? [...kindsOfState.keys()] : Object.keys(SLOTS)).map(k => ({ id: k, name: kindName(k), n: slotsOfKind(k) })).sort((a, b) => a.n - b.n),
          places: { total, used, queued: queued(id, '', true, t), over: Math.max(0, over), most: MOST_SLOTS, raw: s.slots, parts, factor }, cells, works: buildings,
          provinces: all.map(p => ({ id: p, sea: byTheSea(s, p), worth: ((s.tw || NONE).find(x => x[0] === p) || NONE)[1] || 0, name: plain(text(`VICTORY_POINTS_${p}`)), mods: Object.entries((s.pm || NOTHING)[p] || NOTHING).map(([k, until]) => ({ id: k, name: text(k) || k, until })) })),
          mods, asleep: asleep.map(x => ({ id: x, name: text(x) || x })), people: { all: headsIn(s), share, sent: Math.round(headsIn(s) * share * people), law: people },
          deposits: resourceNames.map(r => { const by = digger(s, r, holds); return { id: r, name: resourceName(r), to: by && by !== holds ? countryName(by) : '', ...depositOf(s, r) }; }).filter(x => x.base || x.add || x.all), more: resourceNames.map(r => [r, resourceName(r)]),
          law: lawOf(s), laws: Object.keys(play.occupation || {}).map(l => [l, text(l) || l]), flags: Object.keys(s.fl || NOTHING), vars: Object.entries(s.v || NOTHING).map(([k, n]) => [k, isList(n) ? `[${n.join(', ')}]` : n]), script: s.do || '', held: holds,
          line: que.map((q, i) => ({ i, b: q.b, name: q.was ? `${buildingName(q.was)} → ${buildingName(q.b)}` : buildingName(q.b), n: q.n, at: q.at || '', here: q.s === id, share: clamp(q.p / buildCost(q.b, q.s, q, t), 0, 1) })).filter(q => q.here),
        };
      },
      decisionNeeds: (id, t = tag) => { const d = decisionOf(id); return judge([...get(d.ast, 'visible', []), ...get(d.ast, 'available', [])], at(d, t)); },
      focusNeeds: (id) => { const f = grove().byId.get(id), { done } = country(tag); return [...f.groups.filter(g => !g.some(x => done[x])).map(g => ({ t: g.map(focusName).join(` ${T('veya')} `), ok: false })), ...judge(parse(f.available || ''), self())]; },
      // States by name or number, those of the played country first.
      findStates(find = '', most = 14) {
        const own = [], other = [], q = find.trim().toLocaleLowerCase();
        for (const id of baseStates.keys()) { const mine = stateOf(id).owner === tag; if (!q && !mine) continue; const name = plain(stateName(id)); if (q && !(String(id) === q || name.toLocaleLowerCase().includes(q))) continue; (mine ? own : other).push({ id, name, owner: stateOf(id).owner }); }
        return [...own.sort((a, b) => usedSlots(stateOf(b.id)) - usedSlots(stateOf(a.id))), ...other].slice(0, most);
      },
      statesOf: (id, t = tag) => { const f = groveOf(t).byId.get(id); return f ? statesOf(f) : NONE; },
      hasResearch: techs.size > 0,
      research() {
        const lab = fillLab(), c = country(tag);
        return {
          auto: Boolean(W.auto.tech), known: Object.keys(c.tech).filter(id => techs.has(id)).length, total: techs.size, speed: 1 + mod(tag, 'research_speed_factor'),
          clubs: (country(tag).grp || NONE).map(id => ({ id, name: plain(text(clubOf(id).name) || clubOf(id).name), gain: clubGain(tag, id), members: membersOf(id).map(countryName), cats: clubOf(id).cats.map(k => plain(text(k) || k.replace(/_/g, ' '))) })),
          slots: lab.map((l, i) => (l.t ? { i, org: l.m || '', orgName: l.m ? plain(orgName(tag, l.m)) : '', id: l.t, name: text(l.t) || l.t, share: clamp(l.p / techNeed(techs.get(l.t)), 0, 1), days: techDays(l.t, l) } : { i, id: '', saved: l.f || 0 })),
          bonuses: c.bon.map(b => ({ name: plain(text(b.name)) || [...b.cats, ...b.techs].map(x => text(x) || x).join(', '), n: b.n, share: b.b, ahead: b.a })),
        };
      },
      techOffers: () => researchable().map((id) => {
        const t = techs.get(id), b = bonusFor(id);
        return { id, name: text(id) || id, folder: text(t.folder || '') || (t.folder || '').replace(/_/g, ' '), year: t.year || 0, days: techDays(id, b ? { b: b.b, a: b.a } : {}), ahead: techAhead(t) > 0, bonus: b ? b.b : 0 };
      }).sort((a, b) => a.folder.localeCompare(b.folder) || a.year - b.year || a.days - b.days),
      techLines: (id) => { const t = techs.get(id) || {}; return [...describeModifiers(parse(t.mods || '')), ...((t.gives || []).length ? [line(T('Açar: {0}', t.gives.map(g => text(g) || g).join(', ')), 'good')] : []), ...describe(parse(t.on_research_complete || ''), self())]; },
      startResearch: research, stopResearch,
      // The windows that are open for whoever plays `by`; with `on`, those that belong to that country or state.
      windows(by = tag, on = '') {
        const out = [];
        for (const g of guis.values()) { const id = on === '' ? g.id : `${g.id}@${on}`; if (windowAt(id, by)) out.push({ id, name: windowName(g, by), context: g.context }); }
        return out;
      },
      hasWindows: guis.size > 0, lostWindows: [...guis.values()].filter(g => (play.windows || {})[g.window] === undefined).map(g => g.window || g.id),
      window: drawWindow, clickWindow, buttonCalled,
      windowTip(id, key, by = tag) {
        if (!drawWindow(id, by)) return [];
        const [node, c] = live.parts.get(key) || [];
        if (!node) return [];
        const said = words2(node.tip || undefined, c), needs = live.g.tests[`${node.name}_click_enabled`];
        // Why a button is off is always told, also where the mod's own tooltip keeps quiet about it.
        const why = needs && !/[\u2713\u2717]/.test(said) && (!said || (node.ready && node.ready(c) === false)) ? judge(needs, c) : [];
        return [...(said ? said.split(/\\n|\n/).map(t => ({ t })) : []), ...why];
      },
      windowOf: (cat) => get(parse((play.categories || {})[cat] || ''), 'scripted_gui', ''),
      balances() {
        const c = country(tag), m = modifiersOf(tag);
        return Object.keys(c.bop).filter(id => bops.has(id)).map((id) => {
          const b = c.bop[id], d = bops.get(id), now = rangeOf(id, b.v), side = (x) => ({ id: x, name: text(x) || x, icon: d.sides[x] || '' });
          return {
            id, name: text(id) || id, desc: text(`${id}_desc`), v: b.v, left: side(b.l), right: side(b.r), weekly: (m.power_balance_daily || 0) * 7 + (m.power_balance_weekly || 0), cat: d.cat,
            ranges: d.ranges.map(r => ({ id: r.id, name: text(r.id) || r.id, min: r.min, max: r.max, on: r === now, lines: [...all(r.ast, 'modifier').flatMap(e => describeModifiers(e.v)), ...describe(get(r.ast, 'on_activate', []), self())] })),
            extra: Object.keys(b.m).map(x => line(text(x) || x, '', describeModifiers(parse((play.statics || {})[x] || '')))),
          };
        });
      },
      takeDecision, judge: (script, t = tag) => judge(parse(script), self(t)), describe: (script, t = tag) => describe(parse(script), self(t)), describeIdea, leaderTraits: (l) => ((l && l.traits) || []).map(t => ({ name: text(t) || t, lines: play.traits[t] ? describeModifiers(parse(play.traits[t])) : [] })),
      // For the map: how another country stands to this one, who rules it, and the colour of an ideology.
      relationTo,
      rulerOf: (t) => (peek(t) || {}).gov || groupOf((nations.get(t) || {}).gov || ''),
      ideologyColour: once((g) => { const m = /\bcolor\s*=\s*(?:rgb\s*)?\{([^}]*)\}/i.exec((play.ideologies || {})[g] || ''), c = m ? m[1].trim().split(/\s+/).map(Number) : []; return c.length === 3 && c.every(n => n >= 0) ? c : FOUR_COLOURS[g] || [110, 104, 128]; }),
      text, plain, ideaName, countryName, ideologyName, focusName, eventName, scopeName, exists, country,
      categoryName: (cat) => text(cat) || cat, categoryIcon: (cat) => { const i = get(parse((play.categories || {})[cat] || ''), 'icon', ''); return isList(i) ? '' : i; },
      setWar(t, on) { if (on) startWar(tag, t); else whitePeace(tag, t); }, dateOf, dayOf,
      eventIds: () => [...events.keys()],
      // Days until the end without the page: the computer plays. `each` may stop it.
      play(days) { for (let i = 0; i < days; i++) day(); },
    };
    if (data.ground) setGround(data.ground);
    return api;
  }

  /* ------------------------------------------------------------------ study */

  // Lets the computer play the tree many times: how often and when each focus is finished.
  function study(data, { runs = 50, until = '1945.1.1', seed = 1, assume = {}, calm = false, first = [], progress = null, words = null } = {}) {
    // Production and training cost time, and matter to a tree only where its scripts ask for them.
    const armed = /has_equipment|has_army_size|num_divisions|has_manpower/.test(JSON.stringify([data.focuses, data.events, ...['decisions', 'triggers', 'effects', 'onActions', 'ideas', 'guis', 'characters', 'bops', 'techs'].map(k => data.play[k])]));
    // Wars are not fought here: whether a tree works does not hang on the luck of a front, and a study takes seconds, not minutes.
    const game = createGame(data, { T: speaker(words), ai: true, quiet: true, unarmed: !armed, war: false, calm, first });  // calm: only the mod and the played country, like the game on the screen
    const done = {}, events = {}, rulers = {}, ideas = {}, sums = {}, touched = new Set();
    const end = dayOf(until), idle = [], add = (key, n) => { if (Number.isFinite(n)) sums[key] = (sums[key] || 0) + n; };
    for (let r = 0; r < runs; r++) {
      game.reset({ seed: seed + r * 7919, assume });
      const W = game.world;
      let waited = 0;
      while (W.day < end && !W.over) { game.day(); if (!W.focus) waited++; }
      game.takeStops();
      idle.push(waited);
      const c = game.country(game.tag);
      for (const id in c.done) { const x = done[id] || (done[id] = { n: 0, sum: 0, first: 1e9, last: 0 }); x.n++; x.sum += c.done[id]; x.first = Math.min(x.first, c.done[id]); x.last = Math.max(x.last, c.done[id]); }
      for (const id in W.fired) events[id] = (events[id] || 0) + 1;
      rulers[c.gov] = (rulers[c.gov] || 0) + 1;
      for (const x of game.touched()) touched.add(x);
      const v = game.view();
      for (const x of v.ideas) ideas[x.id] = (ideas[x.id] || 0) + 1;
      for (const [key, n] of Object.entries({ pp: c.pp, stability: v.stability, support: v.warSupport, ...v.factories, manpower: v.manpower, states: v.states })) add(key, n);
      for (const key in c.v) add(`var:${key}`, c.v[key]);
      if (progress) progress(r + 1, runs);
    }
    return {
      runs, until, rulers, events, ideas, sums, touched: [...touched], idle: idle.reduce((a, b) => a + b, 0) / Math.max(1, runs), missing: [...game.missing.values()], problems: [...game.problems.keys()],
      focuses: game.focuses.map(f => ({ id: f.id, n: (done[f.id] || {}).n || 0, average: done[f.id] ? Math.round(done[f.id].sum / done[f.id].n) : 0, first: (done[f.id] || {}).first || 0, last: (done[f.id] || {}).last || 0 })),
    };
  }

  // Runs every reward, decision and choice once, each in the world of the first day, and tells what went wrong in it.
  function tryAll(data, { progress = null, words = null } = {}) {
    const T = speaker(words), game = createGame(data, { T, quiet: true, unarmed: true, war: false });
    game.reset({ seed: 1 });
    const first = game.save(), list = game.everyDeed(), wrong = new Map();
    const tell = (text, from) => { const x = wrong.get(text) || { text, from: [] }; if (!x.from.includes(from)) x.from.push(from); wrong.set(text, x); };
    for (const [i, deed] of list.entries()) {
      game.load(first);
      game.problems.clear();
      try { deed.run(); } catch (e) { tell(T('Çalışırken durdu: {0}', String((e && e.message) || e)), deed.from); }
      for (const text of game.problems.keys()) tell(text, deed.from);
      if (progress) progress(i + 1, list.length);
    }
    return { count: list.length, wrong: [...wrong.values()], strange: game.strangeNames() };
  }

  // What can be typed besides script: name, how it is written. The page explains them, see SHORT_LINES in app.html.
  const LINES = [
    ['not', /^\?\s*!\s*(.+)$/s], ['ask', /^(?:\?\s*|(?:ko.ul|test)\s+(?!=))(.+)$/is], ['event', /^event\s+(\S+)(?:\s+([A-Z][A-Z0-9]{2}))?$/i], ['focus', /^(?:odak|focus)\s+(\S+)$/i], ['begin', /^(?:ba.la|begin)\s+(\S+)$/i],
    ['decision', /^(?:karar|decision)\s+(\S+)$/i], ['take', /^(?:al|take)\s+(\S+)$/i], ['hire', /^(?:ata|hire)\s+(\S+)$/i], ['learn', /^(?:ara.t.r|research)\s+(\S+)$/i], ['idea', /^(?:fikir|idea)\s+(\S+)$/i], ['tech', /^(?:tek|tech)\s+(\S+)$/i], ['answer', /^(?:se.|option)\s+(\d+)$/i], ['days', /^(?:g.n|day)\s+(\d+)$/i],
    ['until', /^(?:bekle|wait)\s+(\d+)\s*\??\s*(.+)$/is], ['date', /^(?:tarih|date)\s+(\d{4}\.\d{1,2}\.\d{1,2})$/i], ['war', /^(?:sava.|war)\s+([A-Z][A-Z0-9]{2})$/i], ['peace', /^(?:bar..|peace)\s+([A-Z][A-Z0-9]{2})$/i],
    ['state', /^(?:eyalet|state)\s+(\d+)(?:\s+([A-Z][A-Z0-9]{2}))?$/i], ['split', /^(?:i.\s+sava.|civil\s+war)\s+(\w+)(?:\s+(0?\.\d+))?$/i], ['as', /^(?:.lke|country)\s+([A-Z][A-Z0-9]{2})$/i], ['send', /^(?:g.nder|send)\s+([^\s=]+)\s+([A-Z][A-Z0-9]{2})$/i], ['player', /^(?:oyuncu|player)\s+([A-Z][A-Z0-9]{2})(?:\s+(kapat|off))?$/i], ['easy', /^(?:kolay|easy)\s+([^\s=]+)(?:\s+(kapat|off))?$/i],
    ['drop', /^(?:b.rak|abandon)$/i], ['steady', /^(?:s.rekli|continuous)(?:\s+([^\s=]+))?$/i], ['fire', /^(?:g.revden\s+al|dismiss)\s+([^\s=]+)$/i], ['grow', /^(?:.zellik|trait)\s+([^\s=]+)\s+([^\s=]+)$/i], ['policy', /^(?:politika|policy)\s+([^\s=]+)(?:\s+([^\s=]+))?$/i],
    ['team', /^(?:ekip|team)\s+(\d+)(?:\s+([^\s=]+))?$/i], ['maker', /^(?:.retici|maker)\s+(\d+)(?:\s+([^\s=]+))?$/i], ['halt', /^(?:proje\s+dur|project\s+stop)\s+([^\s=]+)$/i], ['project', /^(?:proje|project)\s+([^\s=]+)(?:\s+(\d+))?(?:\s+([^\s=]+))?$/i],
    ['plan', /^(?:operasyon|operation)\s+([^\s=]+)\s+([A-Z][A-Z0-9]{2})(?:\s+(\d+))?$/i], ['mission', /^(?:ajan|agent)\s+(\d+)(?:\s+(\w+)(?:\s+([A-Z][A-Z0-9]{2}))?)?$/i], ['cipher', /^(?:.ifre|cipher)\s+([A-Z][A-Z0-9]{2})$/i], ['guests', /^(?:g.n.ll.|volunteers)\s+([A-Z][A-Z0-9]{2})(?:\s+(\d+))?$/i], ['attache', /^(?:ata.e|attache)\s+([A-Z][A-Z0-9]{2})$/i],
    ['agency', /^(?:te.kilat|agency)(?:\s+([^\s=]+))?$/i], ['prize', /^(?:.d.l|prize)\s+(\d+)(?:\s+([^\s=]+))?$/i], ['make', /^(?:.ret|produce)\s+([^\s=]+)$/i], ['train', /^(?:e.it|train)\s+(\d+)\s+([^=]+)$/i],
    ['trade', /^(?:ticaret|trade)\s+([^\s=]+)\s+(-?\d+)$/i], ['adopt', /^(?:doktrin|doctrine)\s+([^\s=]+)$/i], ['press', /^(?:pencere|window)\s+([^\s=]+)\s+([^\s=]+)(?:\s+(\w+))?$/i],
    ['finish', /^(?:bitir|finish)\s+(\d+)$/i], ['mend', /^(?:onar|repair)\s+(\d+)(?:\s+(\S+))?$/i], ['turn', /^(?:d.n..t.r|convert)\s+(\d+)\s+(\S+)$/i],
  ];
  const readLine = (line) => { for (const [k, test] of LINES) { const m = test.exec(line); if (m) return { k, a: m[1], b: m[2], c: m[3] }; } return { k: 'code', a: line }; };
  // The steps of a scenario: one a line, script may go over several; what follows # is said, not done.
  function readSteps(text) {
    const steps = [];
    let part = '', depth = 0, from = 0;
    for (const [i, raw] of String(text).split('\n').entries()) {
      const line = raw.replace(/#.*$/, '').trim();
      if (!line) { const said = /#\s*(.+)$/.exec(raw); if (said && !part) steps.push({ k: 'say', a: said[1], line: i + 1, text: said[1] }); continue; }
      if (!part) from = i + 1;
      part += (part ? ' ' : '') + line;
      depth += (line.match(/\{/g) || []).length - (line.match(/\}/g) || []).length;
      if (depth > 0) continue;
      steps.push({ ...readLine(part), line: from, text: part });
      part = ''; depth = 0;
    }
    if (part) steps.push({ k: 'code', a: part, line: from, text: part, open: true });
    return steps;
  }
  const EASY = { insaat: 'build', build: 'build', odak: 'focus', focus: 'focus', teknoloji: 'tech', tech: 'tech', kosul: 'checks', checks: 'checks', bedava: 'free', free: 'free' };

  // Does what a line says, wherever it was written. Returns what is wrong with it, if anything.
  function carryOut(game, { k, a, b, c }, as, T) {
    const { world } = game, up = (s) => String(s || '').toUpperCase(), no = (what) => ({ t: T('Böyle bir {0} yok: {1}.', what, a) }), refused = (t, needs) => ({ t, needs });
    if (k === 'easy') { const key = EASY[a.toLowerCase().replace(/\u015f/g, 's').replace(/\u0131/g, 'i')]; if (!key) return no(T('kolaylık')); game.setEasy(key, !b); return null; }
    if (k === 'answer') {
      if (!game.pending) return refused(T('Cevap bekleyen event yok.'));
      const n = Number(a), of = game.choicesOf(game.pending.id);  // counted as they are written in the mod
      if (n < 1 || n > of) return refused(T('Bu eventin {0} seçeneği var.', of));
      if (!game.pending.options.some(o => o.i === n - 1)) return refused(T('{0}. seçenek kapalı: koşulu tutmuyor.', n));
      game.answer(n - 1);
      return null;
    }
    if (k === 'event') { if (!game.eventIds().includes(a)) return no('event'); if (b) game.run(`${up(b)} = { country_event = ${a} }`); else game.fireEvent(a); return null; }
    if (k === 'focus' || k === 'begin') {
      if (!game.byId.has(a)) return no(T('odak'));
      if (k === 'begin') return game.begin(a) ? null : refused(world.focus ? T('Başka bir odak sürüyor.') : T('Odak şu an başlatılamıyor.'), game.focusNeeds(a));
      if (world.focus && world.focus.id === a) world.focus = null;
      game.complete(a);
      return null;
    }
    if (k === 'decision' || k === 'take') {
      if (!game.hasDecision(a)) { const like = game.aimedAt(a); return like !== a ? refused(like ? T('Bu karar bir hedef ister, örneğin: {0}', like) : T('Bu kararın şu an hedefi yok.')) : no(T('karar')); }
      if (k === 'decision') game.takeDecision(a, true, as); else if (game.takeDecision(a, false, as) === false) return refused(T('Karar şu an alınamıyor.'), game.decisionNeeds(a, as));
      return null;
    }
    if (k === 'drop') { game.abandon(); return null; }
    if (k === 'steady') return game.carryOn(a || '') ? null : refused(T('Sürekli odak şu an başlatılamıyor.'));
    if (k === 'fire') return game.dismiss(a) === false ? refused(T('{0} şu an görevden alınamıyor.', a)) : null;
    if (k === 'grow' || k === 'policy') {
      if (!game.orgs().some(o => o.id === a)) return no(T('kuruluş'));
      return (k === 'grow' ? game.growOrg(a, b) : game.givePolicy(a, b || '')) ? null : refused(T('{0} şu an seçilemiyor.', b));
    }
    if (k === 'team' || k === 'maker') return game.engage(k === 'team' ? 'lab' : 'line', Number(a) - 1, b || '') === false ? refused(T('{0} şu an görev alamıyor.', b)) : null;
    if (k === 'project') return game.startProject(a, Number(b) || 0, c || '') ? null : refused(T('Proje şu an başlatılamıyor.'));
    if (k === 'halt') { game.stopProject(a); return null; }
    if (k === 'plan') { if (!game.agents().plans.some(x => x.id === a)) return no(T('operasyon')); return game.startPlan(a, up(b), c) ? null : refused(T('Operasyon başlatılamıyor: {0}', game.plan(a, up(b)).why), game.plan(a, up(b)).needs); }
    if (k === 'mission') { const x = game.agents().list[Number(a) - 1]; if (!x) return no(T('ajan')); return game.orderAgent(x.id, b || '', up(c)) ? null : refused(T('Ajan bu görevi alamıyor.')); }
    if (k === 'cipher') return game.exists(up(a)) ? (game.breakCipher(up(a)) ? null : refused(T('Şifre dairesi yok veya şifre zaten çözülmüş.'))) : no(T('ülke'));
    if (k === 'guests' || k === 'attache') {  // by the same rules as the buttons
      const to = up(a);
      if (!game.exists(to)) return no(T('ülke'));
      const way = game.dealings(to).find(x => x.id === k), room = game.guestRoom(to), n = Number(b) || room;
      if (!way) return refused(T('{0} şu an yardım alamıyor: savaşta değil, düşmanın veya ataşen zaten orada.', game.countryName(to)));
      if (way.stop) return refused(way.stop);
      if (k === 'attache') { game.deal(to, k); return null; }
      return n > room ? refused(T('En fazla {0} tümen gönderilebilir.', room)) : game.sendGuests(to, n) ? null : refused(T('Gönüllü gönderilemiyor.'));
    }
    if (k === 'agency') return game.agencyWork(a || '') ? null : refused(T('Teşkilat şu an bunu yapamıyor.'));
    if (k === 'prize') return game.choosePrize(Number(a) - 1, b) === false ? refused(T('Seçilecek deneme ödülü yok.')) : null;
    if (k === 'make') return game.makeLine(a) === false ? refused(T('{0} üretilemiyor.', a)) : null;
    if (k === 'train') return game.train(b.trim(), Number(a)) === false ? refused(T('{0} eğitilemiyor.', b)) : null;
    if (k === 'trade') return game.trade(a, Number(b)) ? null : refused(T('Bu ticaret yapılamıyor.'));
    if (k === 'adopt') return game.adoptDoctrine(a) === false ? refused(T('{0} şu an benimsenemiyor.', a)) : null;
    if (k === 'send') { const m = game.motionOf(a, up(b), as); return m === undefined ? no(T('diplomasi eylemi')) : m === null ? refused(T('{0} şu an bu ülkeye gönderilemiyor.', a)) : m.stop ? refused(m.stop, m.needs) : game.sendMotion(a, up(b), as) ? null : refused(T('{0} şu an bu ülkeye gönderilemiyor.', a)); }
    if (k === 'player') return game.setPlayer(up(a), !b) ? null : no(T('ülke'));
    if (k === 'press') return game.clickWindow(a, b, c || undefined, as) === false ? refused(T('Bu düğmeye basılamıyor.')) : null;
    if (k === 'hire') return game.appoint(a) === false ? refused(T('{0} şu an atanamıyor.', a)) : null;
    if (k === 'learn') return game.startResearch(a) === false ? refused(T('{0} şu an araştırılamıyor.', a)) : null;
    if (k === 'war' || k === 'peace') { if (!game.exists(up(a)) || up(a) === game.tag) return no(T('ülke')); game.setWar(up(a), k === 'war'); return null; }
    if (['state', 'finish', 'mend', 'turn'].includes(k) && !game.hasState(a)) return no(T('eyalet'));
    if (k === 'finish') { game.finishAt(Number(a)); return null; }
    if (k === 'mend') { game.repair(Number(a), b); return null; }
    if (k === 'turn') return game.convert(b, Number(a)) ? null : refused(T('Bu bina burada dönüştürülemiyor.'));
    game.run({ idea: `add_ideas = ${a}`, tech: `set_technology = { ${a} = 1 }`, state: `${up(b) || game.tag} = { transfer_state = ${a} }`, split: `start_civil_war = { ideology = ${a} size = ${b || 0.5} }` }[k] || a, as);
    return null;
  }

  // Runs one scenario in a fresh world. Every step tells what it did; a question that is answered with no, and a
  // command that the language does not know, make it fail.
  // write: also returns the questions that would hold at the end.
  function runScenario(game, { text, start, seed = 1, write = false }, T) {
    game.reset({ seed, ...(start ? { start } : {}) });
    const first = write ? game.look() : null;
    const steps = readSteps(text), out = [], told = (x) => (x.real ? T('{0} oyunda var, burada hesaplanmıyor.', x.key) : x.near ? T('{0} tanınmıyor. Şunu mu demek istedin: {1}?', x.key, x.near) : T('{0} tanınmıyor.', x.key));
    let as = game.tag, ok = true, asked = 0;
    const next = (i) => { for (let j = i + 1; j < steps.length; j++) if (steps[j].k !== 'say') return steps[j]; return null; };
    // Days go by. An event waits for the line after it, if that one answers; else its first choice is taken.
    const travel = (until, i, step, enough) => {
      while (game.world.day < until && !game.world.over && !(enough && enough())) {
        if (game.pending) { const said = next(i); if (said && said.k === 'answer') break; step.list.push(T('Event çıktı: {0}. İlk seçenek seçildi.', game.pending.id)); game.answer((game.pending.options[0] || { i: 0 }).i); continue; }
        game.day();
      }
      game.takeStops();
      if (game.pending) step.list.push(T('Cevap bekleyen event: {0}', game.pending.id));
    };
    for (const [i, s] of steps.entries()) {
      const step = { ...s, ok: true, list: [] }, { world } = game, say = (t, good = step.ok) => { step.list.push(t); step.ok = good; };
      if (s.k === 'say') { out.push(step); continue; }
      const before = game.look(), wrong = new Set(game.problems.keys());
      game.met.clear();
      const known = (yes, what) => { if (!yes) say(T('Böyle bir {0} yok: {1}.', what, s.a), false); return yes; };
      try {
        if (s.k === 'ask' || s.k === 'not') {
          const r = game.test(s.a, as), want = s.k === 'ask';
          asked++;
          step.ok = r === want;
          step.needs = game.why(s.a, as);
          step.list.push(r === true ? T('Doğru') : r === false ? T('Yanlış') : T('Bilinmiyor'));
        } else if (s.k === 'until') {
          asked++;
          const from = world.day;
          travel(from + Number(s.a), i, step, () => game.test(s.b, as) === true);
          step.ok = game.test(s.b, as) === true;
          say(step.ok ? T('{0} gün sonra doğru', world.day - from) : T('{0} günde olmadı', world.day - from));
          if (!step.ok) step.needs = game.why(s.b, as);
        } else if (s.k === 'days') travel(world.day + Number(s.a), i, step);
        else if (s.k === 'date') travel(dayOf(s.a), i, step);
        else if (s.k === 'as') { if (known(game.exists(s.a.toUpperCase()), T('ülke'))) as = s.a.toUpperCase(); }
        else { const odd = carryOut(game, s, as, T); if (odd) { say(odd.t, false); step.needs = odd.needs; } }
      } catch (e) { say(T('Çalışırken durdu: {0}', String((e && e.message) || e)), false); }
      if (s.open) say(T('Kapanmayan parantez'), false);
      if (!['ask', 'not', 'until', 'as', 'easy'].includes(s.k)) {
        for (const x of game.problems.keys()) if (!wrong.has(x) || game.met.has(x)) say(x, false);
        // What the step ran into, and what it writes itself in a branch that did not run.
        const said = new Set(s.text.split(/[\s={}<>"]+/));
        for (const x of game.strangeNames()) if (game.met.has(`${x.kind} ${x.key}`) || said.has(x.key)) say(told(x), x.real ? step.ok : false);
        const list = game.changes(before);
        step.list.push(...list.slice(0, 30));
        if (list.length > 30) step.list.push(T('ve {0} değişiklik daha', list.length - 30));
        if (!list.length && !step.list.length && s.k === 'code') { step.list.push(T('Çalıştı ama hiçbir şey değişmedi.')); step.none = true; }
      }
      step.day = game.world.day;
      ok = ok && step.ok;
      out.push(step);
    }
    return { ok, asked, day: game.world.day, steps: out, touched: game.touched(), ...(write ? { more: game.expect(first) } : {}) };
  }
  // Writes the scenario of a focus, a decision or an event: it is done once, and what it has changed becomes the questions.
  // For one thing its text, for a list one after the other in the same world.
  function writeScenario(data, { kind, id, items = null, calm = true, words = null, progress = null }) {
    const T = speaker(words), game = createGame(data, { T, calm, live: true });
    if (items) return items.map((x, i) => { if (progress) progress(i + 1, items.length); return { id: x.key, name: x.name, text: writeOne(game, x.kind, x.id, T, x.pick) }; });
    return writeOne(game, kind, id, T);
  }
  function writeOne(game, kind, id, T, pick = 0) {
    game.reset({ seed: 1 });
    const word = (t) => t.split(' ')[0], lines = [`# ${kind === 'focus' ? game.plain(game.focusName(id)) : kind === 'event' ? game.plain(game.eventName(id)) : id}`];
    let asked = 0;
    // One thing is done; whatever is different after it is asked for.
    const stage = (line, run, more = []) => { const before = game.look(); lines.push(line); run(); const seen = [...more, ...game.expect(before)].slice(0, 40); asked += seen.length; lines.push(...seen); };
    if (kind === 'focus') stage(`${word(T('odak ID'))} ${id}`, () => game.complete(id), [`? has_completed_focus = ${id}`]);
    else if (kind === 'event') stage(`event ${id}`, () => game.fireEvent(id));
    else {
      const full = game.aimedAt(id);
      if (!full) return [...lines, `# ${T('Bu kararın şu an hedefi yok.')}`].join('\n');
      stage(`${word(T('karar ID'))} ${full}`, () => game.takeDecision(full, true));
    }
    let chosen = false;
    // The events that follow from it within weeks belong to it.
    for (let i = 0; i < 8; i++) {
      const from = game.world.day;
      while (!game.pending && game.world.day < from + 45 && game.world.q.some(j => j.to === game.tag)) game.day();
      if (!game.pending) break;
      if (game.world.day > from) lines.push(`${word(T('gün 30'))} ${game.world.day - from}`);
      const open = game.pending.options.map(o => o.i), wanted = !chosen && game.pending.id === id, there = wanted && open.includes(pick);
      if (!open.length) { lines.push(`# ${T('Bu eventin açık seçeneği yok.')}`); break; }
      if (wanted) { chosen = true; if (!there) lines.push(`# ${T('{0}. seçenek kapalı: koşulu tutmuyor.', pick + 1)}`); }
      const n = there ? pick : open[0];
      stage(`${word(T('seç 1'))} ${n + 1}  # ${game.plain(game.eventName(game.pending.id))}`, () => game.answer(n));
    }
    if (!asked) lines.push(`# ${T('Bu ilk günde bir şey değiştirmiyor.')}`);
    return lines.join('\n');
  }
  function runScenarios(data, { list = [], calm = true, words = null, progress = null } = {}) {
    const T = speaker(words), game = createGame(data, { T, date: undefined, calm, live: true });
    return list.map((x, i) => { const done = runScenario(game, x, T); if (progress) progress(i + 1, list.length); return { id: x.id, name: x.name, ...done }; });
  }

  // What a war needs of the map, from what the worker in map.js has read. ids: the states in its order.
  const groundOf = (ids, m, seas) => ({ ids, seas, near: Array.from(m.near, i => i - 1), coast: Array.from(m.coast.subarray(1, ids.length + 1)), x: Array.from(m.cx.subarray(1, ids.length + 1)), y: Array.from(m.cy.subarray(1, ids.length + 1)), w: m.w, terrain: m.terrain });

  const lib = { createGame, study, tryAll, runScenarios, writeScenario, carryOut, readLine, readSteps, parse, dayOf, dateOf, groundOf };
  if (typeof module !== 'undefined' && module.exports) module.exports = lib;
  else root.FocusSim = lib;

  // As a worker: one study per message.
  if (typeof WorkerGlobalScope !== 'undefined' && root instanceof WorkerGlobalScope) {
    root.onmessage = ({ data: job }) => {
      try {
        const result = (job.all ? tryAll : job.tests ? runScenarios : job.write ? writeScenario : study)(job.data, { ...job.options, progress: (n, of) => { if (n % 5 === 0) root.postMessage({ progress: n / of }); } });
        root.postMessage({ result });
      } catch (e) { root.postMessage({ error: String((e && e.message) || e) }); }
    };
  }
})(typeof self !== 'undefined' ? self : globalThis);
