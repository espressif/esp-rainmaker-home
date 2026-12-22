Feature: Sign in on the Espressif sign-in page
  RainMaker Neo signs in on the Espressif sign-in page (Chrome tab on Android,
  system sheet on iOS): the terms tick, closing it, the account screens after it,
  app restarts, a browser sign-in closed on another deployment, and a scanned
  deployment.

  Background:
    Given the app is launched
    And user should be on login screen

  Scenario: A first sign-in shows the terms tick and one button that stays off until it is ticked
    When user switches to the "rm" deployment
    Then the terms tick should not be shown
    When user switches to the "rmneo" deployment
    Then the terms tick should be shown
    And Use another account should not be shown
    And Sign in with Espressif should be disabled
    When user ticks the terms box
    Then Sign in with Espressif should be enabled
    When user ticks the terms box
    Then Sign in with Espressif should be disabled

  Scenario: Closing the sign-in page on a first sign-in asks for the terms again
    When user switches to the "rm" deployment
    And user switches to the "rmneo" deployment
    And user opens the Espressif sign-in page
    And user closes the Espressif sign-in page
    And user restarts the app
    Then user should be on login screen
    And the terms tick should be shown
    And Use another account should not be shown

  Scenario: After a logout both buttons show and the terms are not asked again
    When user switches to the "rm" deployment
    And user switches to the "rmneo" deployment
    Then the terms tick should be shown
    When user login with "registered user 1" and "registered user 1 password"
    Then user should land on the home screen
    When user logs out of the app
    Then user should be on login screen
    And the terms tick should not be shown
    And Sign in with Espressif should be enabled
    And Use another account should be shown
    When user restarts the app
    Then user should be on login screen
    And the terms tick should not be shown
    And Use another account should be shown

  Scenario: Closing the Espressif sign-in page returns to the login screen
    When user opens the Espressif sign-in page
    And user closes the Espressif sign-in page
    Then user should be on login screen
    And no error toast should be shown

  Scenario: Change password shows after an Espressif sign-in and an app restart
    When user login with "registered user 1" and "registered user 1 password"
    Then user should land on the home screen
    And change password should be shown in account security
    When user restarts the app
    Then user should land on the home screen
    And change password should be shown in account security

  Scenario: The session survives an app restart and a logout stays after one
    When user login with "registered user 1" and "registered user 1 password"
    Then user should land on the home screen
    When user restarts the app
    Then user should land on the home screen
    When user logs out of the app
    And user restarts the app
    Then user should be on login screen

  Scenario: A closed Classic browser sign-in does not block the Espressif sign-in
    Given the phone is Android
    When user switches to the "rm" deployment
    And user taps the "apple" login button
    Then the "apple" auth page should open
    When user cancels the third-party login
    And user switches to the "rmneo" deployment
    And user login with "registered user 1" and "registered user 1 password"
    Then user should land on the home screen

  Scenario: A scanned Neo config with sign-in settings shows Sign in with Espressif
    Given the deployment has Espressif sign-in settings
    When user scans a Neo config QR with the Espressif sign-in settings
    Then the Sign in with Espressif button should be shown
    When user switches back to the built-in Neo deployment
    Then the Sign in with Espressif button should be shown
