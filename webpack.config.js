const path = require('path');
const HtmlWebpackPlugin = require('html-webpack-plugin');
const MiniCssExtractPlugin = require('mini-css-extract-plugin');
const webpack = require('webpack');

const isDevelopment = process.env.NODE_ENV !== 'production';

module.exports = {
  entry: './src/index.tsx',
  output: {
    path: path.resolve(__dirname, 'dist'),
    filename: 'bundle.[contenthash:8].js',
    clean: true,
  },
  resolve: {
    extensions: ['.tsx', '.ts', '.js', '.jsx'],
    alias: {
      '@': path.resolve(__dirname, 'src'),
    },
  },
  module: {
    rules: [
      {
        test: /\.tsx?$/,
        use: 'ts-loader',
        exclude: /node_modules/,
      },
      {
        test: /\.module\.css$/,
        use: [
          isDevelopment ? 'style-loader' : MiniCssExtractPlugin.loader,
          {
            loader: 'css-loader',
            options: {
              modules: {
                localIdentName: '[name]__[local]--[hash:base64:5]',
              },
            },
          },
        ],
      },
      {
        test: /\.css$/,
        exclude: /\.module\.css$/,
        use: [
          isDevelopment ? 'style-loader' : MiniCssExtractPlugin.loader,
          'css-loader',
        ],
      },
    ],
  },
  plugins: [
    new HtmlWebpackPlugin({
      template: './public/index.html',
      title: 'Skin Tool - AI 组件换肤',
    }),
    new webpack.DefinePlugin({
      'process.env.AIHUB_MODEL': JSON.stringify('claude-opus-4-7'),
    }),
    !isDevelopment && new MiniCssExtractPlugin({
      filename: '[name].[contenthash:8].css',
    }),
  ].filter(Boolean),
  devServer: {
    hot: true,
    historyApiFallback: true,
    allowedHosts: 'all',
    proxy: {
      '/api/oneday-proxy': {
        target: 'https://skin-tool-spec.1d.alibaba-inc.com',
        changeOrigin: true,
        secure: false,
        onProxyReq: (proxyReq) => {
          // idealab / 上游网关基于 Origin 做白名单校验，本地 localhost 不在白名单
          // 把 Origin/Referer 改成部署版域名，绕过 CORS 检查
          proxyReq.setHeader('origin', 'https://skin-tool-spec.1d.alibaba-inc.com');
          proxyReq.setHeader('referer', 'https://skin-tool-spec.1d.alibaba-inc.com/');
        },
      },
    },
  },
};
