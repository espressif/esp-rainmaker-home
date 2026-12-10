Feature: Sign up on the Espressif sign-in page
  RainMaker Neo creates accounts on the Espressif sign-in page that "Sign in with
  Espressif" opens (Chrome tab on Android, system sheet on iOS), not in the app.

  Background:
    Given the app is launched
    And user should be on login screen

  @sanity
  Scenario: Create an account on the Espressif page and sign in
    When user opens the Espressif sign-in page
    And user creates a new account on the Espressif page with password "Welcome01!"
    Then user should land on the home screen
