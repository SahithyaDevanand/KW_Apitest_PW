// Cucumber settings. Tags are chosen on the command line: npx cucumber-js --tags "@regression"
module.exports = {
  default: {
    requireModule: ['ts-node/register/transpile-only'],
    require: ['features/support/**/*.ts', 'features/step-definitions/**/*.ts'],
    paths: ['features/**/*.feature'],
    format: [
      'html:reports/cucumber-report.html',
      'json:reports/cucumber-report.json',
      // the Allure reporter needs a file name here to write its results (it prints nothing into it)
      'allure-cucumberjs/reporter:reports/allure-reporter.txt',
      'pretty', // the terminal output: the one format without a file
    ],
    formatOptions: { resultsDir: 'allure-results', snippetInterface: 'async-await' },
    publishQuiet: true,
  },
};
